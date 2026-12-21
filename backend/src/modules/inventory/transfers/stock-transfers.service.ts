import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import { parseDateOnly } from '../../../common/validation/date-only';
import { roundQty, toDecimal } from '../../../common/validation/decimal';
import type { Prisma } from '../../../generated/prisma/client';
import type { TransferStatus } from '../../../generated/prisma/enums';
import { AuditService } from '../../../core/audit/audit.service';
import { DocumentNumberService } from '../../../core/numbering/document-number.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { ProductsService } from '../../master-data/products/products.service';
import { actorId } from '../../master-data/shared';
import { WarehousesService } from '../../master-data/warehouses/warehouses.service';
import { documentDate, invalidStatus } from '../documents/document-rules';
import { StockEngine } from '../engine/stock-engine.service';
import type { CreateStockTransferDto, ListStockTransfersQuery, StockTransferLineDto, UpdateStockTransferDto } from './dto/stock-transfer.dto';

const WAREHOUSE_REF = { select: { id: true, code: true, name: true } } as const;
const TRANSFER_INCLUDE = {
  fromWarehouse: WAREHOUSE_REF,
  toWarehouse: WAREHOUSE_REF,
  lines: {
    include: {
      product: { select: { id: true, sku: true, name: true } },
      uom: { select: { id: true, code: true, name: true } },
    },
  },
} as const satisfies Prisma.StockTransferInclude;

export type StockTransferView = Prisma.StockTransferGetPayload<{ include: typeof TRANSFER_INCLUDE }>;

type Tx = Prisma.TransactionClient;
type LineData = { productId: string; uomId: string; conversionFactor: Prisma.Decimal; qty: Prisma.Decimal; baseQty: Prisma.Decimal };
const ONE_DAY_MS = 86_400_000;
const ENTITY = 'StockTransfer';

/**
 * DRAFT → IN_TRANSIT (TRANSFER_OUT di gudang asal) → RECEIVED (TRANSFER_IN di tujuan).
 * Batal saat IN_TRANSIT mengembalikan barang ke gudang asal. Tanpa jurnal; HPP tetap.
 * Engine selalu dipanggil SEBELUM status diubah (kontrak basis moving average).
 */
@Injectable()
export class StockTransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: DocumentNumberService,
    private readonly warehouses: WarehousesService,
    private readonly products: ProductsService,
    private readonly engine: StockEngine,
  ) {}

  async list(query: ListStockTransfersQuery): Promise<Paginated<StockTransferView>> {
    const where: Prisma.StockTransferWhereInput = { deletedAt: null, status: query.status };
    if (query.warehouseId) where.OR = [{ fromWarehouseId: query.warehouseId }, { toWarehouseId: query.warehouseId }];
    if (query.search) where.number = { contains: query.search, mode: 'insensitive' };
    if (query.from || query.to) {
      where.date = {
        ...(query.from ? { gte: parseDateOnly(query.from) } : {}),
        ...(query.to ? { lt: new Date(parseDateOnly(query.to).getTime() + ONE_DAY_MS) } : {}),
      };
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.stockTransfer.findMany({
        where,
        include: TRANSFER_INCLUDE,
        orderBy: [{ date: query.sortOrder }, { number: query.sortOrder }],
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.stockTransfer.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Tx | PrismaService = this.prisma): Promise<StockTransferView> {
    const doc = await db.stockTransfer.findFirst({ where: { id, deletedAt: null }, include: TRANSFER_INCLUDE });
    if (!doc) throw new NotFoundException('Dokumen transfer stok tidak ditemukan');
    return doc;
  }

  create(dto: CreateStockTransferDto): Promise<StockTransferView> {
    return this.prisma.$transaction(async (tx) => {
      const date = await documentDate(tx, dto.date);
      await this.assertRoute(tx, dto.fromWarehouseId, dto.toWarehouseId);
      const lines = await this.buildLines(tx, dto.lines);
      const number = await this.numbering.next(tx, 'STOCK_TRANSFER', date);
      const created = await tx.stockTransfer.create({
        data: {
          number,
          date,
          fromWarehouseId: dto.fromWarehouseId,
          toWarehouseId: dto.toWarehouseId,
          notes: dto.notes,
          createdById: actorId(),
          updatedById: actorId(),
          lines: { create: lines },
        },
        include: TRANSFER_INCLUDE,
      });
      await this.audit.record(tx, { action: 'CREATE', entityType: ENTITY, entityId: created.id, after: created });
      return created;
    });
  }

  update(id: string, dto: UpdateStockTransferDto): Promise<StockTransferView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      const date = dto.date ? await documentDate(tx, dto.date) : undefined;
      const fromWarehouseId = dto.fromWarehouseId ?? before.fromWarehouseId;
      const toWarehouseId = dto.toWarehouseId ?? before.toWarehouseId;
      if (dto.fromWarehouseId || dto.toWarehouseId) await this.assertRoute(tx, fromWarehouseId, toWarehouseId);
      if (dto.lines) {
        const lines = await this.buildLines(tx, dto.lines);
        await tx.stockTransferLine.deleteMany({ where: { stockTransferId: id } });
        await tx.stockTransferLine.createMany({ data: lines.map((line) => ({ ...line, stockTransferId: id })) });
      }
      await tx.stockTransfer.update({
        where: { id },
        data: { date, fromWarehouseId, toWarehouseId, notes: dto.notes, updatedById: actorId() },
      });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, { action: 'UPDATE', entityType: ENTITY, entityId: id, before, after });
      return after;
    });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      await tx.stockTransfer.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: ENTITY, entityId: id, before });
    });
  }

  ship(id: string): Promise<StockTransferView> {
    return this.move(id, ['DRAFT'], 'IN_TRANSIT', 'UPDATE', (doc) =>
      doc.lines.map((line) => ({ kind: 'TRANSFER_OUT' as const, productId: line.productId, warehouseId: doc.fromWarehouseId, qty: line.baseQty })),
    );
  }

  receive(id: string): Promise<StockTransferView> {
    return this.move(id, ['IN_TRANSIT'], 'RECEIVED', 'UPDATE', (doc) =>
      doc.lines.map((line) => ({ kind: 'TRANSFER_IN' as const, productId: line.productId, warehouseId: doc.toWarehouseId, qty: line.baseQty })),
    );
  }

  /** DRAFT: batal tanpa movement. IN_TRANSIT: barang kembali ke gudang asal. */
  cancel(id: string): Promise<StockTransferView> {
    return this.move(id, ['DRAFT', 'IN_TRANSIT'], 'CANCELLED', 'CANCEL', (doc) =>
      doc.status === 'IN_TRANSIT'
        ? doc.lines.map((line) => ({ kind: 'TRANSFER_IN' as const, productId: line.productId, warehouseId: doc.fromWarehouseId, qty: line.baseQty }))
        : [],
    );
  }

  private move(
    id: string,
    from: TransferStatus[],
    to: TransferStatus,
    action: 'UPDATE' | 'CANCEL',
    operations: (doc: StockTransferView) => Parameters<StockEngine['apply']>[2],
  ): Promise<StockTransferView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, from);
      await this.engine.apply(tx, { refType: 'STOCK_TRANSFER', refId: id, refNumber: before.number, date: before.date }, operations(before));
      const now = new Date();
      await tx.stockTransfer.update({
        where: { id },
        data: {
          status: to,
          ...(to === 'IN_TRANSIT' ? { shippedAt: now } : {}),
          ...(to === 'RECEIVED' ? { receivedAt: now } : {}),
          updatedById: actorId(),
        },
      });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, { action, entityType: ENTITY, entityId: id, before: { status: before.status }, after: { status: after.status } });
      return after;
    });
  }

  private async lockForStatus(tx: Tx, id: string, allowed: TransferStatus[]): Promise<StockTransferView> {
    await tx.$queryRaw`SELECT "id" FROM "stock_transfers" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const doc = await this.findOne(id, tx);
    if (!allowed.includes(doc.status)) throw invalidStatus();
    return doc;
  }

  private async assertRoute(tx: Tx, fromWarehouseId: string, toWarehouseId: string): Promise<void> {
    if (fromWarehouseId === toWarehouseId) throw new UnprocessableEntityException('Gudang asal dan tujuan harus berbeda');
    await this.warehouses.assertUsable(tx, fromWarehouseId);
    await this.warehouses.assertUsable(tx, toWarehouseId);
  }

  private async buildLines(tx: Tx, inputs: StockTransferLineDto[]): Promise<LineData[]> {
    const keys = inputs.map((line) => `${line.productId}|${line.uomId}`);
    if (new Set(keys).size !== keys.length) throw new UnprocessableEntityException('Baris produk dan satuan duplikat');
    const lines: LineData[] = [];
    for (const input of inputs) {
      const { conversionFactor } = await this.products.resolveUom(tx, input.productId, input.uomId);
      const qty = toDecimal(input.qty);
      const baseQty = roundQty(qty.mul(conversionFactor));
      if (baseQty.lte(0)) throw new UnprocessableEntityException('Kuantitas dalam satuan dasar harus lebih dari 0');
      lines.push({ productId: input.productId, uomId: input.uomId, conversionFactor, qty, baseQty });
    }
    return lines;
  }
}
