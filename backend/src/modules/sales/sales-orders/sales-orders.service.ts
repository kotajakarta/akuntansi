import { ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { computeLine, sumTotals } from '../../../common/documents/line-amounts';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import { parseDateOnly } from '../../../common/validation/date-only';
import { roundQty, toDecimal } from '../../../common/validation/decimal';
import { Prisma } from '../../../generated/prisma/client';
import type { SalesOrderStatus } from '../../../generated/prisma/enums';
import { AuditService } from '../../../core/audit/audit.service';
import { permissionsOf } from '../../../core/auth/permissions';
import type { AuthUser } from '../../../core/auth/types/auth-user';
import { DocumentNumberService } from '../../../core/numbering/document-number.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { documentDate, invalidStatus } from '../../inventory/documents/document-rules';
import { StockEngine } from '../../inventory/engine/stock-engine.service';
import { customerExposure } from '../../master-data/partners/credit-exposure';
import { PricingService } from '../../master-data/pricing/pricing.service';
import { ProductsService } from '../../master-data/products/products.service';
import { actorId } from '../../master-data/shared';
import { resolveTaxSnapshot } from '../../master-data/tax-rates/tax-snapshot';
import { WarehousesService } from '../../master-data/warehouses/warehouses.service';
import type { CreateSalesOrderDto, ListSalesOrdersQuery, SalesOrderLineDto, UpdateSalesOrderDto } from './dto/sales-order.dto';

export const SALES_ORDER_INCLUDE = {
  customer: { select: { id: true, code: true, name: true, address: true, creditLimit: true, paymentTermDays: true } },
  warehouse: { select: { id: true, code: true, name: true } },
  priceList: { select: { id: true, code: true, name: true } },
  lines: {
    include: {
      product: { select: { id: true, sku: true, name: true } },
      uom: { select: { id: true, code: true, name: true } },
    },
  },
} as const satisfies Prisma.SalesOrderInclude;

export type SalesOrderView = Prisma.SalesOrderGetPayload<{ include: typeof SALES_ORDER_INCLUDE }>;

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
const ENTITY = 'SalesOrder';

@Injectable()
export class SalesOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: DocumentNumberService,
    private readonly warehouses: WarehousesService,
    private readonly products: ProductsService,
    private readonly pricing: PricingService,
    private readonly engine: StockEngine,
  ) {}

  async list(query: ListSalesOrdersQuery): Promise<Paginated<SalesOrderView>> {
    const where: Prisma.SalesOrderWhereInput = {
      deletedAt: null,
      status: query.status,
      customerId: query.customerId,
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
      this.prisma.salesOrder.findMany({
        where,
        include: SALES_ORDER_INCLUDE,
        orderBy: [{ date: query.sortOrder }, { number: query.sortOrder }],
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.salesOrder.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Tx | PrismaService = this.prisma): Promise<SalesOrderView> {
    const doc = await db.salesOrder.findFirst({ where: { id, deletedAt: null }, include: SALES_ORDER_INCLUDE });
    if (!doc) throw new NotFoundException('Sales Order tidak ditemukan');
    return doc;
  }

  /** Kunci baris SO (FOR UPDATE) dan pastikan status termasuk `allowed`. */
  async lockForStatus(tx: Tx, id: string, allowed: SalesOrderStatus[]): Promise<SalesOrderView> {
    await tx.$queryRaw`SELECT "id" FROM "sales_orders" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const doc = await this.findOne(id, tx);
    if (!allowed.includes(doc.status)) throw invalidStatus();
    return doc;
  }

  /** Hitung ulang status SO berdasarkan qty terkirim dan qty tertagih. */
  async refreshStatus(tx: Tx, id: string): Promise<SalesOrderStatus> {
    const so = await this.findOne(id, tx);
    if (!(['CONFIRMED', 'PARTIALLY_SHIPPED', 'SHIPPED'] as SalesOrderStatus[]).includes(so.status)) {
      return so.status;
    }
    const allShipped = so.lines.every((l) => l.shippedBaseQty.gte(l.baseQty));
    const anyShipped = so.lines.some((l) => l.shippedBaseQty.gt(0));

    let next: SalesOrderStatus = 'CONFIRMED';
    if (allShipped) {
      const doLines = await tx.deliveryOrderLine.findMany({
        where: { deliveryOrder: { salesOrderId: id, status: 'POSTED', deletedAt: null } },
        select: { baseQty: true, invoicedBaseQty: true },
      });
      const allInvoiced = doLines.length > 0 && doLines.every((l) => l.invoicedBaseQty.gte(l.baseQty));
      next = allInvoiced ? 'COMPLETED' : 'SHIPPED';
    } else if (anyShipped) {
      next = 'PARTIALLY_SHIPPED';
    }

    if (next !== so.status) {
      await tx.salesOrder.update({ where: { id }, data: { status: next, updatedById: actorId() } });
      await this.audit.record(tx, {
        action: 'UPDATE',
        entityType: ENTITY,
        entityId: id,
        before: { status: so.status },
        after: { status: next },
      });
    }
    return next;
  }

  create(dto: CreateSalesOrderDto, user: AuthUser): Promise<SalesOrderView> {
    return this.prisma.$transaction(async (tx) => {
      const date = await documentDate(tx, dto.date);
      const customer = await this.assertCustomer(tx, dto.customerId);
      await this.assertNormalWarehouse(tx, dto.warehouseId);
      const canOverride = permissionsOf(user.roles).has('sales.price_override');
      const lines = await this.buildLines(tx, customer.id, date, dto.lines, canOverride);
      const totals = sumTotals(lines);
      const number = await this.numbering.next(tx, 'SALES_ORDER', date);
      const userId = actorId();

      const created = await tx.salesOrder.create({
        data: {
          number,
          date,
          customerId: customer.id,
          warehouseId: dto.warehouseId,
          priceListId: customer.priceListId,
          paymentTermDays: dto.paymentTermDays ?? customer.paymentTermDays,
          notes: dto.notes,
          ...totals,
          createdById: userId,
          updatedById: userId,
          lines: { create: lines },
        },
        include: SALES_ORDER_INCLUDE,
      });
      await this.audit.record(tx, { action: 'CREATE', entityType: ENTITY, entityId: created.id, after: created });
      return created;
    });
  }

  update(id: string, dto: UpdateSalesOrderDto, user: AuthUser): Promise<SalesOrderView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      const date = dto.date ? await documentDate(tx, dto.date) : before.date;
      const customerId = dto.customerId ?? before.customerId;
      const customer = await this.assertCustomer(tx, customerId);
      const warehouseId = dto.warehouseId ?? before.warehouseId;
      if (dto.warehouseId) await this.assertNormalWarehouse(tx, warehouseId);

      let totals: ReturnType<typeof sumTotals> | undefined;
      if (dto.lines || dto.customerId || dto.date) {
        const canOverride = permissionsOf(user.roles).has('sales.price_override');
        const inputs: SalesOrderLineDto[] =
          dto.lines ??
          before.lines.map((l) => ({
            productId: l.productId,
            uomId: l.uomId,
            qty: l.qty.toString(),
            unitPrice: l.unitPrice.toString(),
            discountPercent: l.discountPercent.toString(),
            taxRateId: l.taxRateId,
          }));
        const built = await this.buildLines(tx, customer.id, date, inputs, canOverride);
        totals = sumTotals(built);
        await tx.salesOrderLine.deleteMany({ where: { salesOrderId: id } });
        await tx.salesOrderLine.createMany({ data: built.map((line) => ({ ...line, salesOrderId: id })) });
      }

      await tx.salesOrder.update({
        where: { id },
        data: {
          date,
          customerId,
          warehouseId,
          priceListId: dto.customerId ? customer.priceListId : before.priceListId,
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
      await tx.salesOrder.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: ENTITY, entityId: id, before });
    });
  }

  confirm(id: string): Promise<SalesOrderView> {
    return this.prisma.$transaction(async (tx) => {
      const header = await tx.salesOrder.findFirst({ where: { id, deletedAt: null }, select: { customerId: true } });
      if (!header) throw new NotFoundException('Sales Order tidak ditemukan');

      // Kunci customer dulu (anti-deadlock & cegah bypass batas kredit paralel), lalu kunci SO.
      const custRows = await tx.$queryRaw<{ credit_limit: Prisma.Decimal }[]>`
        SELECT "credit_limit" FROM "customers" WHERE "id" = ${header.customerId}::uuid AND "deleted_at" IS NULL FOR UPDATE`;
      const creditLimit = custRows[0] ? new Prisma.Decimal(custRows[0].credit_limit) : null;
      if (creditLimit === null) throw new UnprocessableEntityException('Customer tidak ditemukan');

      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      if (creditLimit.gt(0)) {
        const exposure = await customerExposure(tx, before.customerId, id);
        if (exposure.add(before.grandTotal).gt(creditLimit)) {
          throw new UnprocessableEntityException({
            message: 'Melebihi batas kredit customer',
            errors: [
              {
                field: 'creditLimit',
                messages: [
                  `batas ${creditLimit.toString()}, eksposur ${exposure.toString()}, nilai SO ${before.grandTotal.toString()}`,
                ],
              },
            ],
          });
        }
      }

      await this.engine.apply(
        tx,
        { refType: 'SALES_ORDER', refId: id, refNumber: before.number, date: before.date },
        before.lines.map((line) => ({
          kind: 'RESERVE' as const,
          productId: line.productId,
          warehouseId: before.warehouseId,
          qty: line.baseQty,
        })),
      );

      for (const line of before.lines) {
        await tx.salesOrderLine.update({ where: { id: line.id }, data: { reservedBaseQty: line.baseQty } });
      }
      await tx.salesOrder.update({
        where: { id },
        data: { status: 'CONFIRMED', confirmedAt: new Date(), updatedById: actorId() },
      });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, {
        action: 'CONFIRM',
        entityType: ENTITY,
        entityId: id,
        before: { status: before.status },
        after: { status: after.status },
      });
      return after;
    });
  }

  cancel(id: string, reason: string): Promise<SalesOrderView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT', 'CONFIRMED', 'PARTIALLY_SHIPPED']);
      const toRelease = before.lines.filter((l) => l.reservedBaseQty.gt(0));
      if (toRelease.length > 0) {
        await this.engine.apply(
          tx,
          { refType: 'SALES_ORDER', refId: id, refNumber: before.number, date: before.date },
          toRelease.map((line) => ({
            kind: 'RELEASE' as const,
            productId: line.productId,
            warehouseId: before.warehouseId,
            qty: line.reservedBaseQty,
          })),
        );
        for (const line of toRelease) {
          await tx.salesOrderLine.update({ where: { id: line.id }, data: { reservedBaseQty: ZERO } });
        }
      }

      await tx.salesOrder.update({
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

  private async assertCustomer(tx: Tx, id: string): Promise<{ id: string; priceListId: string | null; paymentTermDays: number }> {
    const customer = await tx.customer.findFirst({
      where: { id, deletedAt: null, isActive: true },
      select: { id: true, priceListId: true, paymentTermDays: true },
    });
    if (!customer) throw new UnprocessableEntityException('Customer tidak ditemukan atau tidak aktif');
    return customer;
  }

  private async assertNormalWarehouse(tx: Tx, id: string): Promise<void> {
    const warehouse = await this.warehouses.assertUsable(tx, id);
    if (warehouse.type !== 'NORMAL') {
      throw new UnprocessableEntityException('Sales Order hanya dapat memakai gudang bertipe NORMAL');
    }
  }

  private async buildLines(
    tx: Tx,
    customerId: string,
    date: Date,
    inputs: SalesOrderLineDto[],
    canOverridePrice: boolean,
  ): Promise<BuiltLine[]> {
    const keys = inputs.map((l) => `${l.productId}|${l.uomId}`);
    if (new Set(keys).size !== keys.length) throw new UnprocessableEntityException('Baris produk dan satuan duplikat');

    const setting = await tx.companySetting.findUniqueOrThrow({
      where: { id: 1 },
      select: { isPkp: true, defaultTaxRateId: true },
    });

    const built: BuiltLine[] = [];
    for (const input of inputs) {
      const { conversionFactor, product } = await this.products.resolveUom(tx, input.productId, input.uomId);
      const qty = toDecimal(input.qty);
      const baseQty = roundQty(qty.mul(conversionFactor));
      if (baseQty.lte(0)) throw new UnprocessableEntityException('Kuantitas dalam satuan dasar harus lebih dari 0');

      const resolved = await this.pricing.resolve({ customerId, productId: input.productId, uomId: input.uomId, qty, date }, tx);
      let unitPrice = resolved.unitPrice;
      if (input.unitPrice !== undefined) {
        const requested = toDecimal(input.unitPrice);
        if (!requested.eq(resolved.unitPrice) && !canOverridePrice) {
          throw new ForbiddenException('Tidak berwenang mengubah harga');
        }
        unitPrice = requested;
      }

      let taxRateId: string | null;
      if (input.taxRateId === undefined) {
        taxRateId = setting.isPkp && product.taxable ? setting.defaultTaxRateId : null;
      } else {
        taxRateId = input.taxRateId;
      }
      if (taxRateId && !setting.isPkp) {
        throw new UnprocessableEntityException('Perusahaan non-PKP tidak memungut PPN');
      }
      const tax = taxRateId ? await resolveTaxSnapshot(tx, taxRateId, date) : null;
      const discountPercent = toDecimal(input.discountPercent ?? '0');
      const amounts = computeLine({ qty, unitPrice, discountPercent, tax });

      built.push({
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
    return built;
  }
}
