import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { FieldError } from '../../../common/http/api-response';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import { parseDateOnly } from '../../../common/validation/date-only';
import { roundCost, roundQty, toDecimal } from '../../../common/validation/decimal';
import { Prisma } from '../../../generated/prisma/client';
import type { PostingStatus, PurchaseOrderStatus } from '../../../generated/prisma/enums';
import { AuditService } from '../../../core/audit/audit.service';
import { DocumentNumberService } from '../../../core/numbering/document-number.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { JournalPostingService } from '../../accounting/journal-posting.service';
import { documentDate, invalidStatus } from '../../inventory/documents/document-rules';
import { StockEngine } from '../../inventory/engine/stock-engine.service';
import { actorId } from '../../master-data/shared';
import { WarehousesService } from '../../master-data/warehouses/warehouses.service';
import { PurchaseOrdersService, type PurchaseOrderView } from '../purchase-orders/purchase-orders.service';
import type {
  CreateGoodsReceiptDto,
  GoodsReceiptLineDto,
  ListGoodsReceiptsQuery,
  UpdateGoodsReceiptDto,
} from './dto/goods-receipt.dto';

const RECEIPT_INCLUDE = {
  purchaseOrder: { select: { id: true, number: true, supplierId: true } },
  warehouse: { select: { id: true, code: true, name: true } },
  lines: {
    include: {
      product: { select: { id: true, sku: true, name: true } },
      uom: { select: { id: true, code: true, name: true } },
    },
  },
} as const satisfies Prisma.GoodsReceiptInclude;

export type GoodsReceiptView = Prisma.GoodsReceiptGetPayload<{ include: typeof RECEIPT_INCLUDE }>;

type Tx = Prisma.TransactionClient;
type BuiltLine = {
  purchaseOrderLineId: string;
  productId: string;
  uomId: string;
  conversionFactor: Prisma.Decimal;
  qty: Prisma.Decimal;
  baseQty: Prisma.Decimal;
  unitCost: Prisma.Decimal;
};

const ZERO = new Prisma.Decimal(0);
const ONE_DAY_MS = 86_400_000;
const ENTITY = 'GoodsReceipt';
const RECEIVABLE_PO_STATUSES: PurchaseOrderStatus[] = ['APPROVED', 'PARTIALLY_RECEIVED'];

@Injectable()
export class GoodsReceiptsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: DocumentNumberService,
    private readonly warehouses: WarehousesService,
    private readonly purchaseOrders: PurchaseOrdersService,
    private readonly engine: StockEngine,
    private readonly journals: JournalPostingService,
  ) {}

  async list(query: ListGoodsReceiptsQuery): Promise<Paginated<GoodsReceiptView>> {
    const where: Prisma.GoodsReceiptWhereInput = {
      deletedAt: null,
      purchaseOrderId: query.purchaseOrderId,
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
      this.prisma.goodsReceipt.findMany({
        where,
        include: RECEIPT_INCLUDE,
        orderBy: [{ date: query.sortOrder }, { number: query.sortOrder }],
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.goodsReceipt.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Tx | PrismaService = this.prisma): Promise<GoodsReceiptView> {
    const doc = await db.goodsReceipt.findFirst({ where: { id, deletedAt: null }, include: RECEIPT_INCLUDE });
    if (!doc) throw new NotFoundException('Dokumen penerimaan barang tidak ditemukan');
    return doc;
  }

  create(dto: CreateGoodsReceiptDto): Promise<GoodsReceiptView> {
    return this.prisma.$transaction(async (tx) => {
      const date = await documentDate(tx, dto.date);
      const po = await this.purchaseOrders.findOne(dto.purchaseOrderId, tx);
      if (!RECEIVABLE_PO_STATUSES.includes(po.status)) throw invalidStatus();

      const warehouseId = dto.warehouseId ?? po.warehouseId;
      await this.warehouses.assertUsable(tx, warehouseId);
      const lines = this.buildLines(po, dto.lines);
      const number = await this.numbering.next(tx, 'GOODS_RECEIPT', date);
      const userId = actorId();

      const created = await tx.goodsReceipt.create({
        data: {
          number,
          date,
          purchaseOrderId: po.id,
          warehouseId,
          supplierDeliveryNo: dto.supplierDeliveryNo,
          notes: dto.notes,
          createdById: userId,
          updatedById: userId,
          lines: { create: lines },
        },
        include: RECEIPT_INCLUDE,
      });
      await this.audit.record(tx, { action: 'CREATE', entityType: ENTITY, entityId: created.id, after: created });
      return created;
    });
  }

  update(id: string, dto: UpdateGoodsReceiptDto): Promise<GoodsReceiptView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      const po = await this.purchaseOrders.findOne(before.purchaseOrderId, tx);
      if (!RECEIVABLE_PO_STATUSES.includes(po.status)) throw invalidStatus();

      const date = dto.date ? await documentDate(tx, dto.date) : before.date;
      const warehouseId = dto.warehouseId ?? before.warehouseId;
      if (dto.warehouseId) await this.warehouses.assertUsable(tx, warehouseId);

      if (dto.lines) {
        const built = this.buildLines(po, dto.lines);
        await tx.goodsReceiptLine.deleteMany({ where: { goodsReceiptId: id } });
        await tx.goodsReceiptLine.createMany({ data: built.map((line) => ({ ...line, goodsReceiptId: id })) });
      }

      await tx.goodsReceipt.update({
        where: { id },
        data: {
          date,
          warehouseId,
          supplierDeliveryNo: dto.supplierDeliveryNo === undefined ? before.supplierDeliveryNo : dto.supplierDeliveryNo,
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
      await tx.goodsReceipt.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: ENTITY, entityId: id, before });
    });
  }

  cancel(id: string): Promise<GoodsReceiptView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      await tx.goodsReceipt.update({ where: { id }, data: { status: 'CANCELLED', updatedById: actorId() } });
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

  post(id: string): Promise<GoodsReceiptView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      const po = await this.purchaseOrders.lockForStatus(tx, before.purchaseOrderId, RECEIVABLE_PO_STATUSES);

      const poLineById = new Map(po.lines.map((l) => [l.id, l]));
      const errors: FieldError[] = [];
      for (const line of before.lines) {
        const poLine = poLineById.get(line.purchaseOrderLineId);
        if (!poLine) throw new UnprocessableEntityException('Baris PO tidak ditemukan');
        const remaining = poLine.baseQty.sub(poLine.receivedBaseQty);
        if (line.baseQty.gt(remaining)) {
          errors.push({ field: poLine.product.sku, messages: [`sisa ${remaining.toString()}, diterima ${line.baseQty.toString()}`] });
        }
      }
      if (errors.length > 0) {
        throw new UnprocessableEntityException({ message: 'Qty diterima melebihi sisa PO', errors });
      }

      const movements = await this.engine.apply(
        tx,
        { refType: 'GOODS_RECEIPT', refId: id, refNumber: before.number, date: before.date },
        before.lines.map((line) => ({
          kind: 'IN' as const,
          productId: line.productId,
          warehouseId: before.warehouseId,
          qty: line.baseQty,
          unitCost: line.unitCost,
        })),
      );

      const receivedByLine = new Map<string, Prisma.Decimal>(po.lines.map((l) => [l.id, l.receivedBaseQty]));
      for (const line of before.lines) {
        const nextReceived = (receivedByLine.get(line.purchaseOrderLineId) ?? ZERO).add(line.baseQty);
        receivedByLine.set(line.purchaseOrderLineId, nextReceived);
        await tx.purchaseOrderLine.update({
          where: { id: line.purchaseOrderLineId },
          data: { receivedBaseQty: nextReceived },
        });
      }

      const allReceived = po.lines.every((l) => (receivedByLine.get(l.id) ?? ZERO).gte(l.baseQty));
      const nextPoStatus: PurchaseOrderStatus = allReceived ? 'RECEIVED' : 'PARTIALLY_RECEIVED';
      await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: nextPoStatus, updatedById: actorId() } });

      const totalValue = movements.reduce((sum, m) => sum.add(m.totalCost), ZERO);
      await this.journals.post(tx, {
        date: before.date,
        source: 'GOODS_RECEIPT',
        refId: id,
        refNumber: before.number,
        notes: before.notes ?? undefined,
        lines: [
          { key: 'INVENTORY', debit: totalValue, description: `Penerimaan ${before.number}` },
          { key: 'GRNI', credit: totalValue, description: `GRNI ${before.number}` },
        ],
      });

      await tx.goodsReceipt.update({
        where: { id },
        data: { status: 'POSTED', postedAt: new Date(), updatedById: actorId() },
      });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, { action: 'POST', entityType: ENTITY, entityId: id, before: { status: before.status }, after });
      await this.audit.record(tx, {
        action: 'UPDATE',
        entityType: 'PurchaseOrder',
        entityId: po.id,
        before: { status: po.status },
        after: { status: nextPoStatus },
      });
      return after;
    });
  }

  private async lockForStatus(tx: Tx, id: string, allowed: PostingStatus[]): Promise<GoodsReceiptView> {
    await tx.$queryRaw`SELECT "id" FROM "goods_receipts" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const doc = await this.findOne(id, tx);
    if (!allowed.includes(doc.status)) throw invalidStatus();
    return doc;
  }

  private buildLines(po: PurchaseOrderView, inputs: GoodsReceiptLineDto[]): BuiltLine[] {
    const ids = inputs.map((l) => l.purchaseOrderLineId);
    if (new Set(ids).size !== ids.length) throw new UnprocessableEntityException('Baris PO duplikat dalam penerimaan');
    const byId = new Map(po.lines.map((l) => [l.id, l]));

    return inputs.map((input) => {
      const poLine = byId.get(input.purchaseOrderLineId);
      if (!poLine) throw new UnprocessableEntityException('Baris PO tidak termasuk dalam PO yang dipilih');
      const qty = toDecimal(input.qty);
      const baseQty = roundQty(qty.mul(poLine.conversionFactor));
      if (baseQty.lte(0)) throw new UnprocessableEntityException('Kuantitas dalam satuan dasar harus lebih dari 0');
      const unitCost = roundCost(poLine.lineSubtotal.sub(poLine.discountAmount).div(poLine.baseQty));
      return {
        purchaseOrderLineId: poLine.id,
        productId: poLine.productId,
        uomId: poLine.uomId,
        conversionFactor: poLine.conversionFactor,
        qty,
        baseQty,
        unitCost,
      };
    });
  }
}
