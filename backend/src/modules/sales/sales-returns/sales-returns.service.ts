import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { prorateLine, sumTotals, type LineAmounts, type TaxSnapshot } from '../../../common/documents/line-amounts';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import { parseDateOnly } from '../../../common/validation/date-only';
import { roundQty, toDecimal } from '../../../common/validation/decimal';
import { Prisma } from '../../../generated/prisma/client';
import type { PostingStatus, ReturnCondition } from '../../../generated/prisma/enums';
import { AuditService } from '../../../core/audit/audit.service';
import { DocumentNumberService } from '../../../core/numbering/document-number.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { JournalPostingService } from '../../accounting/journal-posting.service';
import { paymentStatusOf } from '../../finance/payment-status';
import { documentDate, invalidStatus } from '../../inventory/documents/document-rules';
import { StockEngine } from '../../inventory/engine/stock-engine.service';
import { actorId } from '../../master-data/shared';
import { WarehousesService } from '../../master-data/warehouses/warehouses.service';
import { SalesInvoicesService } from '../sales-invoices/sales-invoices.service';
import type {
  CreateSalesReturnDto,
  ListSalesReturnsQuery,
  SalesReturnLineDto,
  UpdateSalesReturnDto,
} from './dto/sales-return.dto';

const RETURN_INCLUDE = {
  customer: { select: { id: true, code: true, name: true } },
  salesInvoice: { select: { id: true, number: true } },
  lines: {
    include: {
      product: { select: { id: true, sku: true, name: true } },
      uom: { select: { id: true, code: true, name: true } },
      warehouse: { select: { id: true, code: true, name: true, type: true } },
    },
  },
} as const satisfies Prisma.SalesReturnInclude;

export type SalesReturnView = Prisma.SalesReturnGetPayload<{ include: typeof RETURN_INCLUDE }>;

type Tx = Prisma.TransactionClient;
type Accumulator = LineAmounts & { baseQty: Prisma.Decimal };
type BuiltLine = {
  salesInvoiceLineId: string;
  productId: string;
  uomId: string;
  conversionFactor: Prisma.Decimal;
  qty: Prisma.Decimal;
  baseQty: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  discountPercent: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  taxRateId: string | null;
  taxRatePercent: Prisma.Decimal;
  dppNumerator: number;
  dppDenominator: number;
  lineSubtotal: Prisma.Decimal;
  dppAmount: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
  condition: ReturnCondition;
  warehouseId: string;
  unitCost: Prisma.Decimal;
};

const ZERO = new Prisma.Decimal(0);
const ONE_DAY_MS = 86_400_000;
const ENTITY = 'SalesReturn';

function emptyAcc(): Accumulator {
  return { baseQty: ZERO, lineSubtotal: ZERO, discountAmount: ZERO, dppAmount: ZERO, taxAmount: ZERO, lineTotal: ZERO };
}

function addAcc(a: Accumulator, b: LineAmounts & { baseQty: Prisma.Decimal }): Accumulator {
  return {
    baseQty: a.baseQty.add(b.baseQty),
    lineSubtotal: a.lineSubtotal.add(b.lineSubtotal),
    discountAmount: a.discountAmount.add(b.discountAmount),
    dppAmount: a.dppAmount.add(b.dppAmount),
    taxAmount: a.taxAmount.add(b.taxAmount),
    lineTotal: a.lineTotal.add(b.lineTotal),
  };
}

@Injectable()
export class SalesReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: DocumentNumberService,
    private readonly warehouses: WarehousesService,
    private readonly invoices: SalesInvoicesService,
    private readonly engine: StockEngine,
    private readonly journals: JournalPostingService,
  ) {}

  async list(query: ListSalesReturnsQuery): Promise<Paginated<SalesReturnView>> {
    const where: Prisma.SalesReturnWhereInput = {
      deletedAt: null,
      customerId: query.customerId,
      salesInvoiceId: query.salesInvoiceId,
      status: query.status,
    };
    if (query.search) where.number = { contains: query.search, mode: 'insensitive' };
    if (query.from || query.to) {
      where.date = {
        ...(query.from ? { gte: parseDateOnly(query.from) } : {}),
        ...(query.to ? { lt: new Date(parseDateOnly(query.to).getTime() + ONE_DAY_MS) } : {}),
      };
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.salesReturn.findMany({
        where,
        include: RETURN_INCLUDE,
        orderBy: [{ date: query.sortOrder }, { number: query.sortOrder }],
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.salesReturn.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Tx | PrismaService = this.prisma): Promise<SalesReturnView> {
    const doc = await db.salesReturn.findFirst({ where: { id, deletedAt: null }, include: RETURN_INCLUDE });
    if (!doc) throw new NotFoundException('Retur penjualan tidak ditemukan');
    return doc;
  }

  create(dto: CreateSalesReturnDto): Promise<SalesReturnView> {
    return this.prisma.$transaction(async (tx) => {
      const date = await documentDate(tx, dto.date);
      const invoice = await tx.salesInvoice.findFirst({ where: { id: dto.salesInvoiceId, deletedAt: null } });
      if (!invoice) throw new NotFoundException('Invoice penjualan tidak ditemukan');
      if (invoice.status !== 'POSTED') throw invalidStatus();

      const lines = await this.buildLines(tx, invoice.id, dto.lines);
      const totals = sumTotals(lines);
      const number = await this.numbering.next(tx, 'SALES_RETURN', date);
      const userId = actorId();

      const created = await tx.salesReturn.create({
        data: {
          number,
          date,
          customerId: invoice.customerId,
          salesInvoiceId: invoice.id,
          reason: dto.reason,
          notes: dto.notes,
          ...totals,
          createdById: userId,
          updatedById: userId,
          lines: { create: lines },
        },
        include: RETURN_INCLUDE,
      });
      await this.audit.record(tx, { action: 'CREATE', entityType: ENTITY, entityId: created.id, after: created });
      return created;
    });
  }

  update(id: string, dto: UpdateSalesReturnDto): Promise<SalesReturnView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      const date = dto.date ? await documentDate(tx, dto.date) : before.date;

      let totals: ReturnType<typeof sumTotals> | undefined;
      if (dto.lines) {
        const built = await this.buildLines(tx, before.salesInvoiceId, dto.lines);
        totals = sumTotals(built);
        await tx.salesReturnLine.deleteMany({ where: { salesReturnId: id } });
        await tx.salesReturnLine.createMany({ data: built.map((line) => ({ ...line, salesReturnId: id })) });
      }

      await tx.salesReturn.update({
        where: { id },
        data: {
          date,
          reason: dto.reason ?? before.reason,
          notes: dto.notes === undefined ? before.notes : dto.notes,
          ...(totals ?? {}),
          updatedById: actorId(),
        },
      });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, { action: 'UPDATE', entityType: ENTITY, entityId: id, before, after });
      return after;
    });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      await tx.salesReturn.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: ENTITY, entityId: id, before });
    });
  }

  cancel(id: string): Promise<SalesReturnView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      await tx.salesReturn.update({ where: { id }, data: { status: 'CANCELLED', updatedById: actorId() } });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, {
        action: 'CANCEL',
        entityType: ENTITY,
        entityId: id,
        before: { status: before.status },
        after: { status: after.status },
      });
      return after;
    });
  }

  post(id: string): Promise<SalesReturnView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      const [invoice] = await this.invoices.lockPostedForPayment(tx, [before.salesInvoiceId], before.customerId);
      if (!invoice) throw new NotFoundException('Invoice penjualan tidak ditemukan');

      // Hitung ulang prorata & validasi qty di bawah kunci invoice agar akurat terhadap retur POSTED lain.
      const recomputed = await this.buildLines(
        tx,
        invoice.id,
        before.lines.map((l) => ({
          salesInvoiceLineId: l.salesInvoiceLineId,
          qty: l.qty.toString(),
          condition: l.condition,
          warehouseId: l.warehouseId,
        })),
      );
      const totals = sumTotals(recomputed);

      const remainingReceivable = invoice.grandTotal.sub(invoice.paidAmount).sub(invoice.creditedAmount);
      if (totals.grandTotal.gt(remainingReceivable)) {
        throw new UnprocessableEntityException('Nilai retur melebihi sisa piutang invoice');
      }

      for (let i = 0; i < before.lines.length; i += 1) {
        const line = before.lines[i]!;
        const fresh = recomputed[i]!;
        await tx.salesReturnLine.update({
          where: { id: line.id },
          data: {
            discountAmount: fresh.discountAmount,
            lineSubtotal: fresh.lineSubtotal,
            dppAmount: fresh.dppAmount,
            taxAmount: fresh.taxAmount,
            lineTotal: fresh.lineTotal,
            unitCost: fresh.unitCost,
          },
        });
      }

      const movements = await this.engine.apply(
        tx,
        { refType: 'SALES_RETURN', refId: id, refNumber: before.number, date: before.date },
        recomputed.map((line) => ({
          kind: 'IN' as const,
          productId: line.productId,
          warehouseId: line.warehouseId,
          qty: line.baseQty,
          unitCost: line.unitCost,
        })),
      );

      const netReturn = totals.subtotal.sub(totals.discountTotal);
      const totalStockCost = movements.reduce((sum, m) => sum.add(m.totalCost), ZERO);
      await this.journals.post(tx, {
        date: before.date,
        source: 'SALES_RETURN',
        refId: id,
        refNumber: before.number,
        notes: before.reason,
        lines: [
          { key: 'SALES_RETURN', debit: netReturn, description: `Retur ${before.number}` },
          { key: 'PPN_OUT', debit: totals.taxTotal, description: `PPN Retur ${before.number}` },
          { key: 'AR', credit: totals.grandTotal, description: `Nota kredit ${before.number}` },
          { key: 'INVENTORY', debit: totalStockCost, description: `Barang retur ${before.number}` },
          { key: 'COGS', credit: totalStockCost, description: `Koreksi HPP ${before.number}` },
        ],
      });

      const nextCredited = invoice.creditedAmount.add(totals.grandTotal);
      const nextPayStatus = paymentStatusOf(invoice.grandTotal, invoice.paidAmount.add(nextCredited));
      await tx.salesInvoice.update({
        where: { id: invoice.id },
        data: { creditedAmount: nextCredited, paymentStatus: nextPayStatus, updatedById: actorId() },
      });

      await tx.salesReturn.update({
        where: { id },
        data: { ...totals, status: 'POSTED', updatedById: actorId() },
      });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, { action: 'POST', entityType: ENTITY, entityId: id, before: { status: before.status }, after });
      await this.audit.record(tx, {
        action: 'UPDATE',
        entityType: 'SalesInvoice',
        entityId: invoice.id,
        before: { creditedAmount: invoice.creditedAmount, paymentStatus: invoice.paymentStatus },
        after: { creditedAmount: nextCredited, paymentStatus: nextPayStatus },
      });
      return after;
    });
  }

  private async lockForStatus(tx: Tx, id: string, allowed: PostingStatus[]): Promise<SalesReturnView> {
    await tx.$queryRaw`SELECT "id" FROM "sales_returns" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const doc = await this.findOne(id, tx);
    if (!allowed.includes(doc.status)) throw invalidStatus();
    return doc;
  }

  private async buildLines(tx: Tx, salesInvoiceId: string, inputs: SalesReturnLineDto[]): Promise<BuiltLine[]> {
    const keys = inputs.map((l) => `${l.salesInvoiceLineId}|${l.condition}`);
    if (new Set(keys).size !== keys.length) throw new UnprocessableEntityException('Baris retur dan kondisi duplikat');

    const lineIds = [...new Set(inputs.map((l) => l.salesInvoiceLineId))];
    const invLines = await tx.salesInvoiceLine.findMany({
      where: { id: { in: lineIds }, salesInvoiceId },
      include: { deliveryOrderLine: { include: { deliveryOrder: { select: { warehouseId: true } } } } },
    });
    if (invLines.length !== lineIds.length) throw new UnprocessableEntityException('Baris invoice tidak ditemukan');
    const invById = new Map(invLines.map((l) => [l.id, l]));

    const postedReturns = await tx.salesReturnLine.findMany({
      where: { salesInvoiceLineId: { in: lineIds }, salesReturn: { status: 'POSTED', deletedAt: null } },
      select: {
        salesInvoiceLineId: true,
        baseQty: true,
        lineSubtotal: true,
        discountAmount: true,
        dppAmount: true,
        taxAmount: true,
        lineTotal: true,
      },
    });
    const accByLine = new Map<string, Accumulator>();
    for (const r of postedReturns) {
      accByLine.set(r.salesInvoiceLineId, addAcc(accByLine.get(r.salesInvoiceLineId) ?? emptyAcc(), r));
    }

    const built: BuiltLine[] = [];
    for (const input of inputs) {
      const invLine = invById.get(input.salesInvoiceLineId)!;
      if (!invLine.deliveryOrderLine) {
        throw new UnprocessableEntityException('Baris invoice tidak memiliki referensi surat jalan');
      }
      const originWarehouseId = invLine.deliveryOrderLine.deliveryOrder.warehouseId;
      let warehouseId: string;
      if (input.condition === 'GOOD') {
        if (input.warehouseId && input.warehouseId !== originWarehouseId) {
          throw new UnprocessableEntityException('Retur kondisi GOOD harus kembali ke gudang pengiriman asal');
        }
        await this.warehouses.assertUsable(tx, originWarehouseId);
        warehouseId = originWarehouseId;
      } else {
        if (!input.warehouseId) throw new UnprocessableEntityException('Retur kondisi DAMAGED wajib memilih gudang DAMAGED');
        const wh = await this.warehouses.assertUsable(tx, input.warehouseId);
        if (wh.type !== 'DAMAGED') throw new UnprocessableEntityException('Retur kondisi DAMAGED harus ke gudang bertipe DAMAGED');
        warehouseId = wh.id;
      }

      const qty = toDecimal(input.qty);
      const baseQty = roundQty(qty.mul(invLine.conversionFactor));
      if (baseQty.lte(0)) throw new UnprocessableEntityException('Kuantitas dalam satuan dasar harus lebih dari 0');

      const already = accByLine.get(invLine.id) ?? emptyAcc();
      if (already.baseQty.add(baseQty).gt(invLine.baseQty)) {
        throw new UnprocessableEntityException('Qty retur melebihi qty yang ditagih');
      }

      const tax: TaxSnapshot | null = invLine.taxRateId
        ? {
            taxRateId: invLine.taxRateId,
            ratePercent: invLine.taxRatePercent,
            dppNumerator: invLine.dppNumerator,
            dppDenominator: invLine.dppDenominator,
          }
        : null;
      const amounts = prorateLine(invLine, baseQty, already, tax);
      accByLine.set(invLine.id, addAcc(already, { ...amounts, baseQty }));

      built.push({
        salesInvoiceLineId: invLine.id,
        productId: invLine.productId,
        uomId: invLine.uomId,
        conversionFactor: invLine.conversionFactor,
        qty,
        baseQty,
        unitPrice: invLine.unitPrice,
        discountPercent: invLine.discountPercent,
        discountAmount: amounts.discountAmount,
        taxRateId: invLine.taxRateId,
        taxRatePercent: invLine.taxRatePercent,
        dppNumerator: invLine.dppNumerator,
        dppDenominator: invLine.dppDenominator,
        lineSubtotal: amounts.lineSubtotal,
        dppAmount: amounts.dppAmount,
        taxAmount: amounts.taxAmount,
        lineTotal: amounts.lineTotal,
        condition: input.condition,
        warehouseId,
        unitCost: invLine.deliveryOrderLine.unitCost,
      });
    }
    return built;
  }
}
