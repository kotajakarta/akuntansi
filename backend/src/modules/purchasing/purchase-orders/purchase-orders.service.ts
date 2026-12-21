import { ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { computeLine, sumTotals } from '../../../common/documents/line-amounts';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import { parseDateOnly } from '../../../common/validation/date-only';
import { roundQty, toDecimal } from '../../../common/validation/decimal';
import { Prisma } from '../../../generated/prisma/client';
import type { PurchaseOrderStatus } from '../../../generated/prisma/enums';
import { AuditService } from '../../../core/audit/audit.service';
import { DocumentNumberService } from '../../../core/numbering/document-number.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { documentDate, invalidStatus } from '../../inventory/documents/document-rules';
import { ProductsService } from '../../master-data/products/products.service';
import { actorId } from '../../master-data/shared';
import { resolveTaxSnapshot } from '../../master-data/tax-rates/tax-snapshot';
import { WarehousesService } from '../../master-data/warehouses/warehouses.service';
import type {
  CreatePurchaseOrderDto,
  ListPurchaseOrdersQuery,
  PurchaseOrderLineDto,
  UpdatePurchaseOrderDto,
} from './dto/purchase-order.dto';

export const PURCHASE_ORDER_INCLUDE = {
  supplier: { select: { id: true, code: true, name: true, isPkp: true } },
  warehouse: { select: { id: true, code: true, name: true } },
  lines: {
    include: {
      product: { select: { id: true, sku: true, name: true } },
      uom: { select: { id: true, code: true, name: true } },
    },
  },
} as const satisfies Prisma.PurchaseOrderInclude;

export type PurchaseOrderView = Prisma.PurchaseOrderGetPayload<{ include: typeof PURCHASE_ORDER_INCLUDE }>;

type Tx = Prisma.TransactionClient;
type BuiltLine = {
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
const ENTITY = 'PurchaseOrder';

@Injectable()
export class PurchaseOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: DocumentNumberService,
    private readonly warehouses: WarehousesService,
    private readonly products: ProductsService,
  ) {}

  async list(query: ListPurchaseOrdersQuery): Promise<Paginated<PurchaseOrderView>> {
    const where: Prisma.PurchaseOrderWhereInput = {
      deletedAt: null,
      status: query.status,
      supplierId: query.supplierId,
      warehouseId: query.warehouseId,
    };
    if (query.search) where.number = { contains: query.search, mode: 'insensitive' };
    if (query.from || query.to) {
      where.date = {
        ...(query.from ? { gte: parseDateOnly(query.from) } : {}),
        ...(query.to ? { lt: new Date(parseDateOnly(query.to).getTime() + ONE_DAY_MS) } : {}),
      };
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.purchaseOrder.findMany({
        where,
        include: PURCHASE_ORDER_INCLUDE,
        orderBy: [{ date: query.sortOrder }, { number: query.sortOrder }],
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.purchaseOrder.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Tx | PrismaService = this.prisma): Promise<PurchaseOrderView> {
    const doc = await db.purchaseOrder.findFirst({ where: { id, deletedAt: null }, include: PURCHASE_ORDER_INCLUDE });
    if (!doc) throw new NotFoundException('Purchase Order tidak ditemukan');
    return doc;
  }

  /** Kunci baris PO (FOR UPDATE) dan pastikan statusnya termasuk `allowed`. */
  async lockForStatus(tx: Tx, id: string, allowed: PurchaseOrderStatus[]): Promise<PurchaseOrderView> {
    await tx.$queryRaw`SELECT "id" FROM "purchase_orders" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const doc = await this.findOne(id, tx);
    if (!allowed.includes(doc.status)) throw invalidStatus();
    return doc;
  }

  create(dto: CreatePurchaseOrderDto): Promise<PurchaseOrderView> {
    return this.prisma.$transaction(async (tx) => {
      const date = await documentDate(tx, dto.date);
      const expectedDate = dto.expectedDate ? parseDateOnly(dto.expectedDate) : null;
      if (expectedDate && expectedDate.getTime() < date.getTime()) {
        throw new UnprocessableEntityException('Tanggal perkiraan terima tidak boleh sebelum tanggal PO');
      }
      const supplier = await this.assertSupplier(tx, dto.supplierId);
      await this.warehouses.assertUsable(tx, dto.warehouseId);
      const lines = await this.buildLines(tx, supplier.isPkp, date, dto.lines);
      const totals = sumTotals(lines);
      const number = await this.numbering.next(tx, 'PURCHASE_ORDER', date);
      const userId = actorId();

      const created = await tx.purchaseOrder.create({
        data: {
          number,
          date,
          expectedDate,
          supplierId: supplier.id,
          warehouseId: dto.warehouseId,
          paymentTermDays: dto.paymentTermDays ?? supplier.paymentTermDays,
          notes: dto.notes,
          ...totals,
          createdById: userId,
          updatedById: userId,
          lines: { create: lines },
        },
        include: PURCHASE_ORDER_INCLUDE,
      });
      await this.audit.record(tx, { action: 'CREATE', entityType: ENTITY, entityId: created.id, after: created });
      return created;
    });
  }

  update(id: string, dto: UpdatePurchaseOrderDto): Promise<PurchaseOrderView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      const date = dto.date ? await documentDate(tx, dto.date) : before.date;
      const expectedDate =
        dto.expectedDate === undefined ? before.expectedDate : dto.expectedDate === null ? null : parseDateOnly(dto.expectedDate);
      if (expectedDate && expectedDate.getTime() < date.getTime()) {
        throw new UnprocessableEntityException('Tanggal perkiraan terima tidak boleh sebelum tanggal PO');
      }
      const supplierId = dto.supplierId ?? before.supplierId;
      const supplier = await this.assertSupplier(tx, supplierId);
      const warehouseId = dto.warehouseId ?? before.warehouseId;
      if (dto.warehouseId) await this.warehouses.assertUsable(tx, warehouseId);

      let totals: ReturnType<typeof sumTotals> | undefined;
      if (dto.lines || dto.supplierId || dto.date) {
        const lineInputs: PurchaseOrderLineDto[] =
          dto.lines ??
          before.lines.map((l) => ({
            productId: l.productId,
            uomId: l.uomId,
            qty: l.qty.toString(),
            unitPrice: l.unitPrice.toString(),
            discountPercent: l.discountPercent.toString(),
            taxRateId: l.taxRateId,
          }));
        const built = await this.buildLines(tx, supplier.isPkp, date, lineInputs);
        totals = sumTotals(built);
        await tx.purchaseOrderLine.deleteMany({ where: { purchaseOrderId: id } });
        await tx.purchaseOrderLine.createMany({ data: built.map((line) => ({ ...line, purchaseOrderId: id })) });
      }

      await tx.purchaseOrder.update({
        where: { id },
        data: {
          date,
          expectedDate,
          supplierId,
          warehouseId,
          paymentTermDays: dto.paymentTermDays ?? before.paymentTermDays,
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
      await tx.purchaseOrder.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: ENTITY, entityId: id, before });
    });
  }

  submit(id: string): Promise<PurchaseOrderView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      const setting = await tx.companySetting.findUniqueOrThrow({ where: { id: 1 }, select: { poApprovalThreshold: true } });
      const now = new Date();
      const autoApprove = setting.poApprovalThreshold.gt(0) && before.grandTotal.lte(setting.poApprovalThreshold);

      await tx.purchaseOrder.update({
        where: { id },
        data: autoApprove
          ? { status: 'APPROVED', submittedAt: now, approvedAt: now, approvedById: null, updatedById: actorId() }
          : { status: 'SUBMITTED', submittedAt: now, updatedById: actorId() },
      });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, {
        action: autoApprove ? 'APPROVE' : 'UPDATE',
        entityType: ENTITY,
        entityId: id,
        before: { status: before.status },
        after: autoApprove ? { status: after.status, auto: true } : { status: after.status },
      });
      return after;
    });
  }

  approve(id: string): Promise<PurchaseOrderView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['SUBMITTED']);
      const approverId = actorId();
      if (before.createdById && before.createdById === approverId) {
        throw new ForbiddenException('Penyetuju tidak boleh pembuat dokumen');
      }
      await tx.purchaseOrder.update({
        where: { id },
        data: { status: 'APPROVED', approvedById: approverId, approvedAt: new Date(), updatedById: approverId },
      });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, {
        action: 'APPROVE',
        entityType: ENTITY,
        entityId: id,
        before: { status: before.status },
        after: { status: after.status },
      });
      return after;
    });
  }

  reject(id: string, reason?: string): Promise<PurchaseOrderView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['SUBMITTED']);
      await tx.purchaseOrder.update({
        where: { id },
        data: { status: 'DRAFT', submittedAt: null, updatedById: actorId() },
      });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, {
        action: 'REJECT',
        entityType: ENTITY,
        entityId: id,
        before: { status: before.status },
        after: { status: after.status, ...(reason ? { reason } : {}) },
      });
      return after;
    });
  }

  cancel(id: string, reason: string): Promise<PurchaseOrderView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT', 'SUBMITTED', 'APPROVED']);
      await tx.purchaseOrder.update({
        where: { id },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason, updatedById: actorId() },
      });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, {
        action: 'CANCEL',
        entityType: ENTITY,
        entityId: id,
        before: { status: before.status },
        after: { status: after.status, reason },
      });
      return after;
    });
  }

  private async assertSupplier(tx: Tx, id: string): Promise<{ id: string; isPkp: boolean; paymentTermDays: number }> {
    const supplier = await tx.supplier.findFirst({
      where: { id, deletedAt: null, isActive: true },
      select: { id: true, isPkp: true, paymentTermDays: true },
    });
    if (!supplier) throw new UnprocessableEntityException('Supplier tidak ditemukan atau tidak aktif');
    return supplier;
  }

  private async buildLines(tx: Tx, supplierIsPkp: boolean, date: Date, inputs: PurchaseOrderLineDto[]): Promise<BuiltLine[]> {
    const keys = inputs.map((l) => `${l.productId}|${l.uomId}`);
    if (new Set(keys).size !== keys.length) throw new UnprocessableEntityException('Baris produk dan satuan duplikat');

    const lines: BuiltLine[] = [];
    for (const input of inputs) {
      const { conversionFactor } = await this.products.resolveUom(tx, input.productId, input.uomId);
      const qty = toDecimal(input.qty);
      const baseQty = roundQty(qty.mul(conversionFactor));
      if (baseQty.lte(0)) throw new UnprocessableEntityException('Kuantitas dalam satuan dasar harus lebih dari 0');

      const taxRateId = input.taxRateId ?? null;
      if (taxRateId && !supplierIsPkp) {
        throw new UnprocessableEntityException('Supplier non-PKP tidak dikenai PPN');
      }
      const tax = taxRateId ? await resolveTaxSnapshot(tx, taxRateId, date) : null;
      const unitPrice = toDecimal(input.unitPrice);
      const discountPercent = toDecimal(input.discountPercent ?? '0');
      const amounts = computeLine({ qty, unitPrice, discountPercent, tax });

      lines.push({
        productId: input.productId,
        uomId: input.uomId,
        conversionFactor,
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
    return lines;
  }
}
