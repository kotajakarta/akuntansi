import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { allocateHeaderDiscount, computeLine, sumTotals, type TaxSnapshot } from '../../../common/documents/line-amounts';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import { parseDateOnly } from '../../../common/validation/date-only';
import { roundQty, toDecimal } from '../../../common/validation/decimal';
import { Prisma, type SalesInvoice } from '../../../generated/prisma/client';
import type { PostingStatus } from '../../../generated/prisma/enums';
import { AuditService } from '../../../core/audit/audit.service';
import { DocumentNumberService } from '../../../core/numbering/document-number.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { JournalPostingService } from '../../accounting/journal-posting.service';
import { paymentStatusOf } from '../../finance/payment-status';
import { documentDate, invalidStatus } from '../../inventory/documents/document-rules';
import { actorId } from '../../master-data/shared';
import { SalesOrdersService } from '../sales-orders/sales-orders.service';
import type {
  CreateSalesInvoiceDto,
  ListSalesInvoicesQuery,
  SalesInvoiceLineDto,
  UpdateSalesInvoiceDto,
  UpdateTaxInvoiceDto,
} from './dto/sales-invoice.dto';

const INVOICE_INCLUDE = {
  customer: { select: { id: true, code: true, name: true } },
  salesOrder: { select: { id: true, number: true } },
  lines: {
    include: {
      product: { select: { id: true, sku: true, name: true } },
      uom: { select: { id: true, code: true, name: true } },
    },
  },
  allocations: {
    where: { payment: { status: 'POSTED', deletedAt: null } },
    select: {
      id: true,
      amount: true,
      payment: { select: { id: true, number: true, date: true, amount: true } },
    },
  },
} as const satisfies Prisma.SalesInvoiceInclude;

type RawInvoiceView = Prisma.SalesInvoiceGetPayload<{ include: typeof INVOICE_INCLUDE }>;
export type SalesInvoiceView = RawInvoiceView & { outstanding: string };

type Tx = Prisma.TransactionClient;
type BuiltLine = {
  deliveryOrderLineId: string;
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
};

const ZERO = new Prisma.Decimal(0);
const ONE_DAY_MS = 86_400_000;
const ENTITY = 'SalesInvoice';

function withOutstanding(doc: RawInvoiceView): SalesInvoiceView {
  return { ...doc, outstanding: doc.grandTotal.sub(doc.paidAmount).sub(doc.creditedAmount).toString() };
}

@Injectable()
export class SalesInvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: DocumentNumberService,
    private readonly salesOrders: SalesOrdersService,
    private readonly journals: JournalPostingService,
  ) {}

  async list(query: ListSalesInvoicesQuery): Promise<Paginated<SalesInvoiceView>> {
    const where: Prisma.SalesInvoiceWhereInput = {
      deletedAt: null,
      customerId: query.customerId,
      status: query.status,
      paymentStatus: query.paymentStatus,
    };
    if (query.search) where.number = { contains: query.search, mode: 'insensitive' };
    if (query.dueBefore) where.dueDate = { lte: parseDateOnly(query.dueBefore) };
    if (query.from || query.to) {
      where.date = {
        ...(query.from ? { gte: parseDateOnly(query.from) } : {}),
        ...(query.to ? { lt: new Date(parseDateOnly(query.to).getTime() + ONE_DAY_MS) } : {}),
      };
    }
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.salesInvoice.findMany({
        where,
        include: INVOICE_INCLUDE,
        orderBy: [{ date: query.sortOrder }, { number: query.sortOrder }],
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.salesInvoice.count({ where }),
    ]);
    return { items: rows.map(withOutstanding), meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Tx | PrismaService = this.prisma): Promise<SalesInvoiceView> {
    const doc = await db.salesInvoice.findFirst({ where: { id, deletedAt: null }, include: INVOICE_INCLUDE });
    if (!doc) throw new NotFoundException('Invoice penjualan tidak ditemukan');
    return withOutstanding(doc);
  }

  /** Kunci invoice POSTED milik customer urut id (FOR UPDATE) untuk pembayaran/retur. */
  async lockPostedForPayment(tx: Tx, ids: string[], customerId: string): Promise<SalesInvoice[]> {
    const sorted = [...new Set(ids)].sort();
    if (sorted.length === 0) return [];
    await tx.$queryRaw`
      SELECT "id" FROM "sales_invoices"
      WHERE "id" = ANY(${sorted}::uuid[]) AND "deleted_at" IS NULL
      ORDER BY "id" FOR UPDATE`;
    const rows = await tx.salesInvoice.findMany({
      where: { id: { in: sorted }, deletedAt: null },
      orderBy: { id: 'asc' },
    });
    if (rows.length !== sorted.length) throw new UnprocessableEntityException('Invoice penjualan tidak ditemukan');
    for (const inv of rows) {
      if (inv.status !== 'POSTED' || inv.customerId !== customerId) {
        throw new UnprocessableEntityException(`Invoice ${inv.number} bukan invoice POSTED milik customer ini`);
      }
    }
    return rows;
  }

  create(dto: CreateSalesInvoiceDto): Promise<SalesInvoiceView> {
    return this.prisma.$transaction(async (tx) => {
      const date = await documentDate(tx, dto.date);
      const so = await this.salesOrders.findOne(dto.salesOrderId, tx);
      const dueDate = dto.dueDate ? parseDateOnly(dto.dueDate) : new Date(date.getTime() + so.paymentTermDays * ONE_DAY_MS);
      if (dueDate.getTime() < date.getTime()) {
        throw new UnprocessableEntityException('Tanggal jatuh tempo tidak boleh sebelum tanggal invoice');
      }

      const headerDiscountAmount = toDecimal(dto.headerDiscountAmount ?? '0');
      const lines = await this.buildLines(tx, so.id, dto.lines, headerDiscountAmount);
      const totals = sumTotals(lines);
      const number = await this.numbering.next(tx, 'SALES_INVOICE', date);
      const userId = actorId();

      const created = await tx.salesInvoice.create({
        data: {
          number,
          date,
          dueDate,
          customerId: so.customerId,
          salesOrderId: so.id,
          headerDiscountAmount,
          notes: dto.notes,
          ...totals,
          createdById: userId,
          updatedById: userId,
          lines: { create: lines },
        },
        include: INVOICE_INCLUDE,
      });
      const view = withOutstanding(created);
      await this.audit.record(tx, { action: 'CREATE', entityType: ENTITY, entityId: created.id, after: view });
      return view;
    });
  }

  update(id: string, dto: UpdateSalesInvoiceDto): Promise<SalesInvoiceView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      if (!before.salesOrderId) throw new UnprocessableEntityException('Invoice tanpa referensi Sales Order');
      const date = dto.date ? await documentDate(tx, dto.date) : before.date;
      const dueDate = dto.dueDate ? parseDateOnly(dto.dueDate) : before.dueDate;
      if (dueDate.getTime() < date.getTime()) {
        throw new UnprocessableEntityException('Tanggal jatuh tempo tidak boleh sebelum tanggal invoice');
      }

      const headerDiscountAmount =
        dto.headerDiscountAmount !== undefined ? toDecimal(dto.headerDiscountAmount) : before.headerDiscountAmount;
      let totals: ReturnType<typeof sumTotals> | undefined;
      if (dto.lines || dto.headerDiscountAmount !== undefined) {
        const inputs: SalesInvoiceLineDto[] =
          dto.lines ??
          before.lines.map((l) => {
            if (!l.deliveryOrderLineId) throw new UnprocessableEntityException('Baris invoice tanpa referensi surat jalan');
            return { deliveryOrderLineId: l.deliveryOrderLineId, qty: l.qty.toString() };
          });
        const built = await this.buildLines(tx, before.salesOrderId, inputs, headerDiscountAmount);
        totals = sumTotals(built);
        await tx.salesInvoiceLine.deleteMany({ where: { salesInvoiceId: id } });
        await tx.salesInvoiceLine.createMany({ data: built.map((line) => ({ ...line, salesInvoiceId: id })) });
      }

      await tx.salesInvoice.update({
        where: { id },
        data: {
          date,
          dueDate,
          headerDiscountAmount,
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
      await tx.salesInvoice.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: ENTITY, entityId: id, before });
    });
  }

  cancel(id: string): Promise<SalesInvoiceView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      await tx.salesInvoice.update({ where: { id }, data: { status: 'CANCELLED', updatedById: actorId() } });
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

  updateTaxInvoice(id: string, dto: UpdateTaxInvoiceDto): Promise<SalesInvoiceView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['POSTED']);
      const taxInvoiceDate = parseDateOnly(dto.taxInvoiceDate);
      await tx.salesInvoice.update({
        where: { id },
        data: { taxInvoiceNo: dto.taxInvoiceNo, taxInvoiceDate, updatedById: actorId() },
      });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, {
        action: 'UPDATE',
        entityType: ENTITY,
        entityId: id,
        before: { taxInvoiceNo: before.taxInvoiceNo, taxInvoiceDate: before.taxInvoiceDate },
        after: { taxInvoiceNo: after.taxInvoiceNo, taxInvoiceDate: after.taxInvoiceDate },
      });
      return after;
    });
  }

  post(id: string): Promise<SalesInvoiceView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      if (before.salesOrderId) {
        await tx.$queryRaw`SELECT "id" FROM "sales_orders" WHERE "id" = ${before.salesOrderId}::uuid FOR UPDATE`;
      }

      const doLineIds = [
        ...new Set(
          before.lines.map((l) => {
            if (!l.deliveryOrderLineId) throw new UnprocessableEntityException('Baris invoice wajib merujuk baris surat jalan');
            return l.deliveryOrderLineId;
          }),
        ),
      ].sort();

      await tx.$queryRaw`
        SELECT "id" FROM "delivery_order_lines"
        WHERE "id" = ANY(${doLineIds}::uuid[])
        ORDER BY "id" FOR UPDATE`;
      const doLines = await tx.deliveryOrderLine.findMany({
        where: { id: { in: doLineIds } },
        include: { deliveryOrder: { select: { status: true, deletedAt: true } } },
      });
      const doById = new Map(doLines.map((d) => [d.id, d]));

      for (const line of before.lines) {
        const doLine = doById.get(line.deliveryOrderLineId as string);
        if (!doLine || doLine.deliveryOrder.status !== 'POSTED' || doLine.deliveryOrder.deletedAt) {
          throw new UnprocessableEntityException('Baris surat jalan tidak valid atau belum diposting');
        }
        const nextInvoiced = doLine.invoicedBaseQty.add(line.baseQty);
        if (nextInvoiced.gt(doLine.baseQty)) {
          throw new UnprocessableEntityException('Qty ditagih melebihi qty terkirim yang belum ditagih');
        }
        await tx.deliveryOrderLine.update({ where: { id: doLine.id }, data: { invoicedBaseQty: nextInvoiced } });
      }

      await this.journals.post(tx, {
        date: before.date,
        source: 'SALES_INVOICE',
        refId: id,
        refNumber: before.number,
        notes: before.notes ?? undefined,
        lines: [
          { key: 'AR', debit: before.grandTotal, description: `Piutang ${before.number}` },
          { key: 'SALES_DISCOUNT', debit: before.discountTotal, description: `Potongan ${before.number}` },
          { key: 'SALES', credit: before.subtotal, description: `Penjualan ${before.number}` },
          { key: 'PPN_OUT', credit: before.taxTotal, description: `PPN Keluaran ${before.number}` },
        ],
      });

      await tx.salesInvoice.update({
        where: { id },
        data: { status: 'POSTED', paymentStatus: paymentStatusOf(before.grandTotal, ZERO), updatedById: actorId() },
      });
      if (before.salesOrderId) await this.salesOrders.refreshStatus(tx, before.salesOrderId);
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, { action: 'POST', entityType: ENTITY, entityId: id, before: { status: before.status }, after });
      return after;
    });
  }

  private async lockForStatus(tx: Tx, id: string, allowed: PostingStatus[]): Promise<SalesInvoiceView> {
    await tx.$queryRaw`SELECT "id" FROM "sales_invoices" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const doc = await this.findOne(id, tx);
    if (!allowed.includes(doc.status)) throw invalidStatus();
    return doc;
  }

  private async buildLines(
    tx: Tx,
    salesOrderId: string,
    inputs: SalesInvoiceLineDto[],
    headerDiscountAmount: Prisma.Decimal,
  ): Promise<BuiltLine[]> {
    const ids = inputs.map((l) => l.deliveryOrderLineId);
    if (new Set(ids).size !== ids.length) throw new UnprocessableEntityException('Baris surat jalan duplikat dalam invoice');

    const doLines = await tx.deliveryOrderLine.findMany({
      where: { id: { in: ids } },
      include: {
        deliveryOrder: { select: { salesOrderId: true, status: true, deletedAt: true } },
        salesOrderLine: true,
      },
    });
    if (doLines.length !== ids.length) throw new UnprocessableEntityException('Baris surat jalan tidak ditemukan');
    const byId = new Map(doLines.map((d) => [d.id, d]));

    const prepared = inputs.map((input) => {
      const doLine = byId.get(input.deliveryOrderLineId)!;
      if (doLine.deliveryOrder.status !== 'POSTED' || doLine.deliveryOrder.deletedAt) {
        throw new UnprocessableEntityException('Surat jalan belum diposting');
      }
      if (doLine.deliveryOrder.salesOrderId !== salesOrderId) {
        throw new UnprocessableEntityException('Baris surat jalan bukan milik Sales Order ini');
      }
      const qty = toDecimal(input.qty);
      const baseQty = roundQty(qty.mul(doLine.conversionFactor));
      if (baseQty.lte(0)) throw new UnprocessableEntityException('Kuantitas dalam satuan dasar harus lebih dari 0');

      const soLine = doLine.salesOrderLine;
      const tax: TaxSnapshot | null = soLine.taxRateId
        ? {
            taxRateId: soLine.taxRateId,
            ratePercent: soLine.taxRatePercent,
            dppNumerator: soLine.dppNumerator,
            dppDenominator: soLine.dppDenominator,
          }
        : null;
      const initial = computeLine({ qty, unitPrice: soLine.unitPrice, discountPercent: soLine.discountPercent, tax });
      const net = initial.lineSubtotal.sub(initial.discountAmount);
      return { doLine, soLine, qty, baseQty, tax, net };
    });

    const extraShares = allocateHeaderDiscount(
      prepared.map((p) => p.net),
      headerDiscountAmount,
    );

    return prepared.map((p, idx) => {
      const amounts = computeLine({
        qty: p.qty,
        unitPrice: p.soLine.unitPrice,
        discountPercent: p.soLine.discountPercent,
        extraDiscount: extraShares[idx],
        tax: p.tax,
      });
      return {
        deliveryOrderLineId: p.doLine.id,
        productId: p.doLine.productId,
        uomId: p.doLine.uomId,
        conversionFactor: p.doLine.conversionFactor,
        qty: p.qty,
        baseQty: p.baseQty,
        unitPrice: p.soLine.unitPrice,
        discountPercent: p.soLine.discountPercent,
        discountAmount: amounts.discountAmount,
        taxRateId: p.tax?.taxRateId ?? null,
        taxRatePercent: p.tax?.ratePercent ?? ZERO,
        dppNumerator: p.tax?.dppNumerator ?? 1,
        dppDenominator: p.tax?.dppDenominator ?? 1,
        lineSubtotal: amounts.lineSubtotal,
        dppAmount: amounts.dppAmount,
        taxAmount: amounts.taxAmount,
        lineTotal: amounts.lineTotal,
      };
    });
  }
}
