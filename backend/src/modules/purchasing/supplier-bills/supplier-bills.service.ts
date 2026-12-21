import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { computeLine, sumTotals } from '../../../common/documents/line-amounts';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import { parseDateOnly } from '../../../common/validation/date-only';
import { roundMoney, roundQty, toDecimal } from '../../../common/validation/decimal';
import { Prisma, type SupplierBill } from '../../../generated/prisma/client';
import type { PostingStatus } from '../../../generated/prisma/enums';
import { AuditService } from '../../../core/audit/audit.service';
import { DocumentNumberService } from '../../../core/numbering/document-number.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { JournalPostingService } from '../../accounting/journal-posting.service';
import { documentDate, invalidStatus } from '../../inventory/documents/document-rules';
import { actorId } from '../../master-data/shared';
import { resolveTaxSnapshot } from '../../master-data/tax-rates/tax-snapshot';
import type {
  CreateSupplierBillDto,
  ListSupplierBillsQuery,
  SupplierBillLineDto,
  UpdateSupplierBillDto,
} from './dto/supplier-bill.dto';

const BILL_INCLUDE = {
  supplier: { select: { id: true, code: true, name: true, isPkp: true } },
  purchaseOrder: { select: { id: true, number: true } },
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
} as const satisfies Prisma.SupplierBillInclude;

type RawBillView = Prisma.SupplierBillGetPayload<{ include: typeof BILL_INCLUDE }>;
export type SupplierBillView = RawBillView & { outstanding: string };

type Tx = Prisma.TransactionClient;
type BuiltLine = {
  goodsReceiptLineId: string;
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
const ENTITY = 'SupplierBill';

function withOutstanding(doc: RawBillView): SupplierBillView {
  return { ...doc, outstanding: doc.grandTotal.sub(doc.paidAmount).toString() };
}

@Injectable()
export class SupplierBillsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: DocumentNumberService,
    private readonly journals: JournalPostingService,
  ) {}

  async list(query: ListSupplierBillsQuery): Promise<Paginated<SupplierBillView>> {
    const where: Prisma.SupplierBillWhereInput = {
      deletedAt: null,
      supplierId: query.supplierId,
      status: query.status,
      paymentStatus: query.paymentStatus,
    };
    if (query.search) {
      where.OR = [
        { number: { contains: query.search, mode: 'insensitive' } },
        { supplierInvoiceNo: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    if (query.dueBefore) where.dueDate = { lte: parseDateOnly(query.dueBefore) };
    if (query.from || query.to) {
      where.date = {
        ...(query.from ? { gte: parseDateOnly(query.from) } : {}),
        ...(query.to ? { lt: new Date(parseDateOnly(query.to).getTime() + ONE_DAY_MS) } : {}),
      };
    }
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.supplierBill.findMany({
        where,
        include: BILL_INCLUDE,
        orderBy: [{ date: query.sortOrder }, { number: query.sortOrder }],
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.supplierBill.count({ where }),
    ]);
    return { items: rows.map(withOutstanding), meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Tx | PrismaService = this.prisma): Promise<SupplierBillView> {
    const doc = await db.supplierBill.findFirst({ where: { id, deletedAt: null }, include: BILL_INCLUDE });
    if (!doc) throw new NotFoundException('Tagihan supplier tidak ditemukan');
    return withOutstanding(doc);
  }

  /** Kunci tagihan POSTED milik supplier urut id (FOR UPDATE) untuk pembayaran. */
  async lockPostedForPayment(tx: Tx, ids: string[], supplierId: string): Promise<SupplierBill[]> {
    const sorted = [...new Set(ids)].sort();
    if (sorted.length === 0) return [];
    await tx.$queryRaw`
      SELECT "id" FROM "supplier_bills"
      WHERE "id" = ANY(${sorted}::uuid[]) AND "deleted_at" IS NULL
      ORDER BY "id" FOR UPDATE`;
    const rows = await tx.supplierBill.findMany({
      where: { id: { in: sorted }, deletedAt: null },
      orderBy: { id: 'asc' },
    });
    if (rows.length !== sorted.length) throw new UnprocessableEntityException('Tagihan supplier tidak ditemukan');
    for (const bill of rows) {
      if (bill.status !== 'POSTED' || bill.supplierId !== supplierId) {
        throw new UnprocessableEntityException(`Tagihan ${bill.number} bukan tagihan POSTED milik supplier ini`);
      }
    }
    return rows;
  }

  create(dto: CreateSupplierBillDto): Promise<SupplierBillView> {
    return this.prisma.$transaction(async (tx) => {
      const date = await documentDate(tx, dto.date);
      const supplier = await tx.supplier.findFirst({
        where: { id: dto.supplierId, deletedAt: null, isActive: true },
        select: { id: true, isPkp: true, paymentTermDays: true },
      });
      if (!supplier) throw new UnprocessableEntityException('Supplier tidak ditemukan atau tidak aktif');

      const { lines, purchaseOrderId, paymentTermDays } = await this.buildLines(tx, supplier.id, supplier.isPkp, date, dto.lines);
      const dueDate = dto.dueDate
        ? parseDateOnly(dto.dueDate)
        : new Date(date.getTime() + (paymentTermDays ?? supplier.paymentTermDays) * ONE_DAY_MS);
      if (dueDate.getTime() < date.getTime()) {
        throw new UnprocessableEntityException('Tanggal jatuh tempo tidak boleh sebelum tanggal tagihan');
      }

      const totals = sumTotals(lines);
      const number = await this.numbering.next(tx, 'SUPPLIER_BILL', date);
      const userId = actorId();

      const created = await tx.supplierBill.create({
        data: {
          number,
          date,
          dueDate,
          supplierId: supplier.id,
          purchaseOrderId,
          supplierInvoiceNo: dto.supplierInvoiceNo.trim(),
          taxInvoiceNo: dto.taxInvoiceNo?.trim() ?? null,
          notes: dto.notes,
          ...totals,
          createdById: userId,
          updatedById: userId,
          lines: { create: lines },
        },
        include: BILL_INCLUDE,
      });
      const view = withOutstanding(created);
      await this.audit.record(tx, { action: 'CREATE', entityType: ENTITY, entityId: created.id, after: view });
      return view;
    });
  }

  update(id: string, dto: UpdateSupplierBillDto): Promise<SupplierBillView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      const date = dto.date ? await documentDate(tx, dto.date) : before.date;
      const dueDate = dto.dueDate ? parseDateOnly(dto.dueDate) : before.dueDate;
      if (dueDate.getTime() < date.getTime()) {
        throw new UnprocessableEntityException('Tanggal jatuh tempo tidak boleh sebelum tanggal tagihan');
      }

      let totals: ReturnType<typeof sumTotals> | undefined;
      let purchaseOrderId = before.purchaseOrderId;
      if (dto.lines || dto.date) {
        const inputs: SupplierBillLineDto[] =
          dto.lines ??
          before.lines.map((l) => {
            if (!l.goodsReceiptLineId) throw new UnprocessableEntityException('Baris tagihan tanpa referensi GRN');
            return {
              goodsReceiptLineId: l.goodsReceiptLineId,
              qty: l.qty.toString(),
              unitPrice: l.unitPrice.toString(),
              discountPercent: l.discountPercent.toString(),
              taxRateId: l.taxRateId,
            };
          });
        const built = await this.buildLines(tx, before.supplierId, before.supplier.isPkp, date, inputs);
        totals = sumTotals(built.lines);
        purchaseOrderId = built.purchaseOrderId;
        await tx.supplierBillLine.deleteMany({ where: { supplierBillId: id } });
        await tx.supplierBillLine.createMany({ data: built.lines.map((line) => ({ ...line, supplierBillId: id })) });
      }

      await tx.supplierBill.update({
        where: { id },
        data: {
          date,
          dueDate,
          purchaseOrderId,
          supplierInvoiceNo: dto.supplierInvoiceNo ? dto.supplierInvoiceNo.trim() : before.supplierInvoiceNo,
          taxInvoiceNo: dto.taxInvoiceNo === undefined ? before.taxInvoiceNo : dto.taxInvoiceNo?.trim() ?? null,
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
      await tx.supplierBill.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: ENTITY, entityId: id, before });
    });
  }

  cancel(id: string): Promise<SupplierBillView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      await tx.supplierBill.update({ where: { id }, data: { status: 'CANCELLED', updatedById: actorId() } });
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

  post(id: string): Promise<SupplierBillView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      const grnLineIds = [
        ...new Set(
          before.lines.map((l) => {
            if (!l.goodsReceiptLineId) throw new UnprocessableEntityException('Baris tagihan wajib merujuk baris GRN');
            return l.goodsReceiptLineId;
          }),
        ),
      ].sort();

      await tx.$queryRaw`
        SELECT "id" FROM "goods_receipt_lines"
        WHERE "id" = ANY(${grnLineIds}::uuid[])
        ORDER BY "id" FOR UPDATE`;
      const grnLines = await tx.goodsReceiptLine.findMany({
        where: { id: { in: grnLineIds } },
        include: { goodsReceipt: { select: { status: true, deletedAt: true } } },
      });
      const grnById = new Map(grnLines.map((g) => [g.id, g]));

      let grniValue = ZERO;
      for (const line of before.lines) {
        const grnLine = grnById.get(line.goodsReceiptLineId as string);
        if (!grnLine || grnLine.goodsReceipt.status !== 'POSTED' || grnLine.goodsReceipt.deletedAt) {
          throw new UnprocessableEntityException('Baris GRN tidak valid atau belum diposting');
        }
        const nextBilled = grnLine.billedBaseQty.add(line.baseQty);
        if (nextBilled.gt(grnLine.baseQty)) {
          throw new UnprocessableEntityException('Qty ditagih melebihi qty diterima yang belum ditagih');
        }
        await tx.goodsReceiptLine.update({ where: { id: grnLine.id }, data: { billedBaseQty: nextBilled } });
        grniValue = grniValue.add(roundMoney(line.baseQty.mul(grnLine.unitCost)));
      }

      const net = before.subtotal.sub(before.discountTotal);
      const variance = net.sub(grniValue);
      await this.journals.post(tx, {
        date: before.date,
        source: 'SUPPLIER_BILL',
        refId: id,
        refNumber: before.number,
        notes: before.notes ?? undefined,
        lines: [
          { key: 'GRNI', debit: grniValue, description: `GRNI ${before.number}` },
          ...(variance.gt(0) ? [{ key: 'COGS' as const, debit: variance, description: `Selisih harga ${before.number}` }] : []),
          ...(variance.lt(0) ? [{ key: 'COGS' as const, credit: variance.abs(), description: `Selisih harga ${before.number}` }] : []),
          { key: 'PPN_IN', debit: before.taxTotal, description: `PPN Masukan ${before.number}` },
          { key: 'AP', credit: before.grandTotal, description: `Hutang ${before.number}` },
        ],
      });

      await tx.supplierBill.update({
        where: { id },
        data: { status: 'POSTED', paymentStatus: 'UNPAID', updatedById: actorId() },
      });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, { action: 'POST', entityType: ENTITY, entityId: id, before: { status: before.status }, after });
      return after;
    });
  }

  private async lockForStatus(tx: Tx, id: string, allowed: PostingStatus[]): Promise<SupplierBillView> {
    await tx.$queryRaw`SELECT "id" FROM "supplier_bills" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const doc = await this.findOne(id, tx);
    if (!allowed.includes(doc.status)) throw invalidStatus();
    return doc;
  }

  private async buildLines(
    tx: Tx,
    supplierId: string,
    supplierIsPkp: boolean,
    date: Date,
    inputs: SupplierBillLineDto[],
  ): Promise<{ lines: BuiltLine[]; purchaseOrderId: string; paymentTermDays: number }> {
    const ids = inputs.map((l) => l.goodsReceiptLineId);
    if (new Set(ids).size !== ids.length) throw new UnprocessableEntityException('Baris GRN duplikat dalam tagihan');

    const grnLines = await tx.goodsReceiptLine.findMany({
      where: { id: { in: ids } },
      include: {
        goodsReceipt: { select: { status: true, deletedAt: true, purchaseOrderId: true } },
        purchaseOrderLine: {
          include: { purchaseOrder: { select: { id: true, supplierId: true, paymentTermDays: true } } },
        },
      },
    });
    if (grnLines.length !== ids.length) throw new UnprocessableEntityException('Baris GRN tidak ditemukan');
    const byId = new Map(grnLines.map((g) => [g.id, g]));

    let purchaseOrderId: string | null = null;
    let paymentTermDays = 0;
    const built: BuiltLine[] = [];

    for (const input of inputs) {
      const grnLine = byId.get(input.goodsReceiptLineId)!;
      if (grnLine.goodsReceipt.status !== 'POSTED' || grnLine.goodsReceipt.deletedAt) {
        throw new UnprocessableEntityException('GRN belum diposting');
      }
      const po = grnLine.purchaseOrderLine.purchaseOrder;
      if (po.supplierId !== supplierId) {
        throw new UnprocessableEntityException('Baris GRN bukan milik supplier ini');
      }
      if (purchaseOrderId === null) {
        purchaseOrderId = po.id;
        paymentTermDays = po.paymentTermDays;
      } else if (purchaseOrderId !== po.id) {
        throw new UnprocessableEntityException('Semua baris tagihan harus berasal dari satu PO yang sama');
      }

      const qty = toDecimal(input.qty);
      const baseQty = roundQty(qty.mul(grnLine.conversionFactor));
      if (baseQty.lte(0)) throw new UnprocessableEntityException('Kuantitas dalam satuan dasar harus lebih dari 0');

      const poLine = grnLine.purchaseOrderLine;
      const unitPrice = input.unitPrice !== undefined ? toDecimal(input.unitPrice) : poLine.unitPrice;
      const discountPercent = input.discountPercent !== undefined ? toDecimal(input.discountPercent) : poLine.discountPercent;
      const taxRateId = input.taxRateId === undefined ? poLine.taxRateId : input.taxRateId;
      if (taxRateId && !supplierIsPkp) {
        throw new UnprocessableEntityException('Supplier non-PKP tidak dikenai PPN');
      }
      const tax = taxRateId ? await resolveTaxSnapshot(tx, taxRateId, date) : null;
      const amounts = computeLine({ qty, unitPrice, discountPercent, tax });

      built.push({
        goodsReceiptLineId: grnLine.id,
        productId: grnLine.productId,
        uomId: grnLine.uomId,
        conversionFactor: grnLine.conversionFactor,
        qty,
        baseQty,
        unitPrice,
        discountPercent,
        discountAmount: amounts.discountAmount,
        taxRateId: tax?.taxRateId ?? null,
        taxRatePercent: tax?.ratePercent ?? ZERO,
        dppNumerator: tax?.dppNumerator ?? 1,
        dppDenominator: tax?.dppDenominator ?? 1,
        lineSubtotal: amounts.lineSubtotal,
        dppAmount: amounts.dppAmount,
        taxAmount: amounts.taxAmount,
        lineTotal: amounts.lineTotal,
      });
    }
    return { lines: built, purchaseOrderId: purchaseOrderId as string, paymentTermDays };
  }
}
