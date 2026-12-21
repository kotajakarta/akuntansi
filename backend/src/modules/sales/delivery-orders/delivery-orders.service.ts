import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { FieldError } from '../../../common/http/api-response';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import { parseDateOnly } from '../../../common/validation/date-only';
import { roundQty, toDecimal } from '../../../common/validation/decimal';
import { Prisma } from '../../../generated/prisma/client';
import type { PostingStatus, SalesOrderStatus } from '../../../generated/prisma/enums';
import { AuditService } from '../../../core/audit/audit.service';
import { DocumentNumberService } from '../../../core/numbering/document-number.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { JournalPostingService } from '../../accounting/journal-posting.service';
import { documentDate, invalidStatus } from '../../inventory/documents/document-rules';
import { StockEngine } from '../../inventory/engine/stock-engine.service';
import { actorId } from '../../master-data/shared';
import { SalesOrdersService, type SalesOrderView } from '../sales-orders/sales-orders.service';
import type {
  CreateDeliveryOrderDto,
  DeliveryOrderLineDto,
  ListDeliveryOrdersQuery,
  UpdateDeliveryOrderDto,
} from './dto/delivery-order.dto';

const DELIVERY_INCLUDE = {
  salesOrder: { select: { id: true, number: true, customerId: true } },
  warehouse: { select: { id: true, code: true, name: true } },
  lines: {
    include: {
      product: { select: { id: true, sku: true, name: true } },
      uom: { select: { id: true, code: true, name: true } },
    },
  },
} as const satisfies Prisma.DeliveryOrderInclude;

export type DeliveryOrderView = Prisma.DeliveryOrderGetPayload<{ include: typeof DELIVERY_INCLUDE }>;

type Tx = Prisma.TransactionClient;
type BuiltLine = {
  salesOrderLineId: string;
  productId: string;
  uomId: string;
  conversionFactor: Prisma.Decimal;
  qty: Prisma.Decimal;
  baseQty: Prisma.Decimal;
};

const ZERO = new Prisma.Decimal(0);
const ONE_DAY_MS = 86_400_000;
const ENTITY = 'DeliveryOrder';
const DELIVERABLE_SO_STATUSES: SalesOrderStatus[] = ['CONFIRMED', 'PARTIALLY_SHIPPED'];

@Injectable()
export class DeliveryOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: DocumentNumberService,
    private readonly salesOrders: SalesOrdersService,
    private readonly engine: StockEngine,
    private readonly journals: JournalPostingService,
  ) {}

  async list(query: ListDeliveryOrdersQuery): Promise<Paginated<DeliveryOrderView>> {
    const where: Prisma.DeliveryOrderWhereInput = {
      deletedAt: null,
      salesOrderId: query.salesOrderId,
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
      this.prisma.deliveryOrder.findMany({
        where,
        include: DELIVERY_INCLUDE,
        orderBy: [{ date: query.sortOrder }, { number: query.sortOrder }],
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.deliveryOrder.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Tx | PrismaService = this.prisma): Promise<DeliveryOrderView> {
    const doc = await db.deliveryOrder.findFirst({ where: { id, deletedAt: null }, include: DELIVERY_INCLUDE });
    if (!doc) throw new NotFoundException('Surat jalan tidak ditemukan');
    return doc;
  }

  create(dto: CreateDeliveryOrderDto): Promise<DeliveryOrderView> {
    return this.prisma.$transaction(async (tx) => {
      const date = await documentDate(tx, dto.date);
      const so = await this.salesOrders.findOne(dto.salesOrderId, tx);
      if (!DELIVERABLE_SO_STATUSES.includes(so.status)) throw invalidStatus();

      const lines = this.buildLines(so, dto.lines);
      const number = await this.numbering.next(tx, 'DELIVERY_ORDER', date);
      const userId = actorId();

      const created = await tx.deliveryOrder.create({
        data: {
          number,
          date,
          salesOrderId: so.id,
          warehouseId: so.warehouseId,
          shippingAddress: dto.shippingAddress ?? so.customer.address ?? null,
          vehicleNo: dto.vehicleNo,
          driverName: dto.driverName,
          notes: dto.notes,
          createdById: userId,
          updatedById: userId,
          lines: { create: lines },
        },
        include: DELIVERY_INCLUDE,
      });
      await this.audit.record(tx, { action: 'CREATE', entityType: ENTITY, entityId: created.id, after: created });
      return created;
    });
  }

  update(id: string, dto: UpdateDeliveryOrderDto): Promise<DeliveryOrderView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      const so = await this.salesOrders.findOne(before.salesOrderId, tx);
      if (!DELIVERABLE_SO_STATUSES.includes(so.status)) throw invalidStatus();

      const date = dto.date ? await documentDate(tx, dto.date) : before.date;
      if (dto.lines) {
        const built = this.buildLines(so, dto.lines);
        await tx.deliveryOrderLine.deleteMany({ where: { deliveryOrderId: id } });
        await tx.deliveryOrderLine.createMany({ data: built.map((line) => ({ ...line, deliveryOrderId: id })) });
      }

      await tx.deliveryOrder.update({
        where: { id },
        data: {
          date,
          shippingAddress: dto.shippingAddress === undefined ? before.shippingAddress : dto.shippingAddress,
          vehicleNo: dto.vehicleNo === undefined ? before.vehicleNo : dto.vehicleNo,
          driverName: dto.driverName === undefined ? before.driverName : dto.driverName,
          notes: dto.notes === undefined ? before.notes : dto.notes,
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
      await tx.deliveryOrder.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: ENTITY, entityId: id, before });
    });
  }

  cancel(id: string): Promise<DeliveryOrderView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      await tx.deliveryOrder.update({ where: { id }, data: { status: 'CANCELLED', updatedById: actorId() } });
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

  post(id: string): Promise<DeliveryOrderView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      const so = await this.salesOrders.lockForStatus(tx, before.salesOrderId, DELIVERABLE_SO_STATUSES);

      const soLineById = new Map(so.lines.map((l) => [l.id, l]));
      const errors: FieldError[] = [];
      for (const line of before.lines) {
        const soLine = soLineById.get(line.salesOrderLineId);
        if (!soLine) throw new UnprocessableEntityException('Baris SO tidak ditemukan');
        if (line.baseQty.gt(soLine.reservedBaseQty)) {
          errors.push({
            field: soLine.product.sku,
            messages: [`sisa ${soLine.reservedBaseQty.toString()}, dikirim ${line.baseQty.toString()}`],
          });
        }
      }
      if (errors.length > 0) {
        throw new UnprocessableEntityException({ message: 'Qty kirim melebihi sisa pesanan', errors });
      }

      const movements = await this.engine.apply(
        tx,
        { refType: 'DELIVERY_ORDER', refId: id, refNumber: before.number, date: before.date },
        before.lines.map((line) => ({
          kind: 'OUT' as const,
          productId: line.productId,
          warehouseId: before.warehouseId,
          qty: line.baseQty,
          fromReserved: true,
        })),
      );

      for (let i = 0; i < before.lines.length; i += 1) {
        const line = before.lines[i]!;
        const movement = movements[i]!;
        const soLine = soLineById.get(line.salesOrderLineId)!;
        await tx.deliveryOrderLine.update({ where: { id: line.id }, data: { unitCost: movement.unitCost } });
        await tx.salesOrderLine.update({
          where: { id: soLine.id },
          data: {
            reservedBaseQty: soLine.reservedBaseQty.sub(line.baseQty),
            shippedBaseQty: soLine.shippedBaseQty.add(line.baseQty),
          },
        });
      }

      const totalCogs = movements.reduce((sum, m) => sum.add(m.totalCost.abs()), ZERO);
      await this.journals.post(tx, {
        date: before.date,
        source: 'DELIVERY_ORDER',
        refId: id,
        refNumber: before.number,
        notes: before.notes ?? undefined,
        lines: [
          { key: 'COGS', debit: totalCogs, description: `HPP ${before.number}` },
          { key: 'INVENTORY', credit: totalCogs, description: `Pengeluaran ${before.number}` },
        ],
      });

      await tx.deliveryOrder.update({
        where: { id },
        data: { status: 'POSTED', postedAt: new Date(), updatedById: actorId() },
      });
      await this.salesOrders.refreshStatus(tx, so.id);
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, { action: 'POST', entityType: ENTITY, entityId: id, before: { status: before.status }, after });
      return after;
    });
  }

  private async lockForStatus(tx: Tx, id: string, allowed: PostingStatus[]): Promise<DeliveryOrderView> {
    await tx.$queryRaw`SELECT "id" FROM "delivery_orders" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const doc = await this.findOne(id, tx);
    if (!allowed.includes(doc.status)) throw invalidStatus();
    return doc;
  }

  private buildLines(so: SalesOrderView, inputs: DeliveryOrderLineDto[]): BuiltLine[] {
    const ids = inputs.map((l) => l.salesOrderLineId);
    if (new Set(ids).size !== ids.length) throw new UnprocessableEntityException('Baris SO duplikat dalam surat jalan');
    const byId = new Map(so.lines.map((l) => [l.id, l]));

    return inputs.map((input) => {
      const soLine = byId.get(input.salesOrderLineId);
      if (!soLine) throw new UnprocessableEntityException('Baris SO tidak termasuk dalam SO yang dipilih');
      const qty = toDecimal(input.qty);
      const baseQty = roundQty(qty.mul(soLine.conversionFactor));
      if (baseQty.lte(0)) throw new UnprocessableEntityException('Kuantitas dalam satuan dasar harus lebih dari 0');
      return {
        salesOrderLineId: soLine.id,
        productId: soLine.productId,
        uomId: soLine.uomId,
        conversionFactor: soLine.conversionFactor,
        qty,
        baseQty,
      };
    });
  }
}
