import { ForbiddenException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import { parseDateOnly } from '../../../common/validation/date-only';
import { Prisma } from '../../../generated/prisma/client';
import type { ApprovalStatus } from '../../../generated/prisma/enums';
import { AuditService } from '../../../core/audit/audit.service';
import { DocumentNumberService } from '../../../core/numbering/document-number.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { JournalPostingService } from '../../accounting/journal-posting.service';
import { actorId } from '../../master-data/shared';
import { WarehousesService } from '../../master-data/warehouses/warehouses.service';
import { activeProducts, documentDate, invalidStatus } from '../documents/document-rules';
import { StockEngine } from '../engine/stock-engine.service';
import type {
  CreateStockAdjustmentDto,
  ListStockAdjustmentsQuery,
  StockAdjustmentLineDto,
  UpdateStockAdjustmentDto,
} from './dto/stock-adjustment.dto';

const ADJUSTMENT_INCLUDE = {
  warehouse: { select: { id: true, code: true, name: true } },
  lines: { include: { product: { select: { id: true, sku: true, name: true, baseUom: { select: { code: true } } } } } },
} as const satisfies Prisma.StockAdjustmentInclude;

export type StockAdjustmentView = Prisma.StockAdjustmentGetPayload<{ include: typeof ADJUSTMENT_INCLUDE }>;

type Tx = Prisma.TransactionClient;
const ZERO = new Prisma.Decimal(0);
const ONE_DAY_MS = 86_400_000;
const ENTITY = 'StockAdjustment';

@Injectable()
export class StockAdjustmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly numbering: DocumentNumberService,
    private readonly warehouses: WarehousesService,
    private readonly engine: StockEngine,
    private readonly journals: JournalPostingService,
  ) {}

  async list(query: ListStockAdjustmentsQuery): Promise<Paginated<StockAdjustmentView>> {
    const where: Prisma.StockAdjustmentWhereInput = { deletedAt: null, status: query.status, warehouseId: query.warehouseId };
    if (query.search) where.number = { contains: query.search, mode: 'insensitive' };
    if (query.from || query.to) {
      where.date = {
        ...(query.from ? { gte: parseDateOnly(query.from) } : {}),
        ...(query.to ? { lt: new Date(parseDateOnly(query.to).getTime() + ONE_DAY_MS) } : {}),
      };
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.stockAdjustment.findMany({
        where,
        include: ADJUSTMENT_INCLUDE,
        orderBy: [{ date: query.sortOrder }, { number: query.sortOrder }],
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.stockAdjustment.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Tx | PrismaService = this.prisma): Promise<StockAdjustmentView> {
    const doc = await db.stockAdjustment.findFirst({ where: { id, deletedAt: null }, include: ADJUSTMENT_INCLUDE });
    if (!doc) throw new NotFoundException('Dokumen penyesuaian stok tidak ditemukan');
    return doc;
  }

  create(dto: CreateStockAdjustmentDto): Promise<StockAdjustmentView> {
    return this.prisma.$transaction(async (tx) => {
      const date = await documentDate(tx, dto.date);
      await this.warehouses.assertUsable(tx, dto.warehouseId);
      const lines = await this.buildLines(tx, dto.warehouseId, dto.lines);
      const number = await this.numbering.next(tx, 'STOCK_ADJUSTMENT', date);
      const created = await tx.stockAdjustment.create({
        data: {
          number,
          date,
          warehouseId: dto.warehouseId,
          reason: dto.reason,
          notes: dto.notes,
          createdById: actorId(),
          updatedById: actorId(),
          lines: { create: lines },
        },
        include: ADJUSTMENT_INCLUDE,
      });
      await this.audit.record(tx, { action: 'CREATE', entityType: ENTITY, entityId: created.id, after: created });
      return created;
    });
  }

  update(id: string, dto: UpdateStockAdjustmentDto): Promise<StockAdjustmentView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      const date = dto.date ? await documentDate(tx, dto.date) : undefined;
      const warehouseId = dto.warehouseId ?? before.warehouseId;
      if (dto.warehouseId) await this.warehouses.assertUsable(tx, dto.warehouseId);
      if (dto.lines || dto.warehouseId) {
        const inputs: StockAdjustmentLineDto[] =
          dto.lines ??
          before.lines.map((line) => ({
            productId: line.productId,
            countedQty: line.countedQty.toString(),
            unitCost: line.unitCost.toString(),
          }));
        const lines = await this.buildLines(tx, warehouseId, inputs);
        await tx.stockAdjustmentLine.deleteMany({ where: { stockAdjustmentId: id } });
        await tx.stockAdjustmentLine.createMany({ data: lines.map((line) => ({ ...line, stockAdjustmentId: id })) });
      }
      await tx.stockAdjustment.update({
        where: { id },
        data: { date, warehouseId, reason: dto.reason, notes: dto.notes, updatedById: actorId() },
      });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, { action: 'UPDATE', entityType: ENTITY, entityId: id, before, after });
      return after;
    });
  }

  async remove(id: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['DRAFT']);
      await tx.stockAdjustment.update({ where: { id }, data: { deletedAt: new Date(), updatedById: actorId() } });
      await this.audit.record(tx, { action: 'DELETE', entityType: ENTITY, entityId: id, before });
    });
  }

  submit(id: string): Promise<StockAdjustmentView> {
    return this.transition(id, ['DRAFT'], 'SUBMITTED', 'UPDATE');
  }

  reject(id: string, reason?: string): Promise<StockAdjustmentView> {
    return this.transition(id, ['SUBMITTED'], 'REJECTED', 'REJECT', reason);
  }

  cancel(id: string): Promise<StockAdjustmentView> {
    return this.transition(id, ['DRAFT', 'SUBMITTED'], 'CANCELLED', 'CANCEL');
  }

  /**
   * Selisih dihitung ulang dari saldo terkunci saat approve (bukan dari systemQty draft),
   * lalu kartu stok, jurnal, dan status ditulis dalam satu transaksi.
   */
  approve(id: string): Promise<StockAdjustmentView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, ['SUBMITTED']);
      const approverId = actorId();
      if (before.createdById && before.createdById === approverId) {
        throw new ForbiddenException('Penyetuju tidak boleh pembuat dokumen');
      }

      const movements = await this.engine.apply(
        tx,
        { refType: 'STOCK_ADJUSTMENT', refId: id, refNumber: before.number, date: before.date },
        before.lines.map((line) => ({
          kind: 'COUNT' as const,
          productId: line.productId,
          warehouseId: before.warehouseId,
          countedQty: line.countedQty,
          unitCost: line.unitCost,
        })),
      );
      const byProduct = new Map(movements.map((m) => [m.productId, m]));
      for (const line of before.lines) {
        const movement = byProduct.get(line.productId);
        await tx.stockAdjustmentLine.update({
          where: { id: line.id },
          data: movement
            ? { systemQty: line.countedQty.sub(movement.qtyChange), differenceQty: movement.qtyChange, unitCost: movement.unitCost }
            : { systemQty: line.countedQty, differenceQty: ZERO },
        });
      }

      const gains = movements.filter((m) => m.totalCost.gt(0)).reduce((sum, m) => sum.add(m.totalCost), ZERO);
      const losses = movements.filter((m) => m.totalCost.lt(0)).reduce((sum, m) => sum.add(m.totalCost.abs()), ZERO);
      await this.journals.post(tx, {
        date: before.date,
        source: 'STOCK_ADJUSTMENT',
        refId: id,
        refNumber: before.number,
        notes: before.reason,
        lines: [
          { key: 'INVENTORY', debit: gains, description: 'Selisih lebih stok' },
          { key: 'INVENTORY_ADJUSTMENT', credit: gains, description: 'Selisih lebih stok' },
          { key: 'INVENTORY_ADJUSTMENT', debit: losses, description: 'Selisih kurang stok' },
          { key: 'INVENTORY', credit: losses, description: 'Selisih kurang stok' },
        ],
      });

      await tx.stockAdjustment.update({
        where: { id },
        data: { status: 'APPROVED', approvedById: approverId, approvedAt: new Date(), updatedById: approverId },
      });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, { action: 'APPROVE', entityType: ENTITY, entityId: id, before, after });
      return after;
    });
  }

  private transition(
    id: string,
    from: ApprovalStatus[],
    to: ApprovalStatus,
    action: 'UPDATE' | 'REJECT' | 'CANCEL',
    reason?: string,
  ): Promise<StockAdjustmentView> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.lockForStatus(tx, id, from);
      await tx.stockAdjustment.update({ where: { id }, data: { status: to, updatedById: actorId() } });
      const after = await this.findOne(id, tx);
      await this.audit.record(tx, {
        action,
        entityType: ENTITY,
        entityId: id,
        before: { status: before.status },
        after: { status: after.status, ...(reason ? { reason } : {}) },
      });
      return after;
    });
  }

  /** Kunci baris dokumen (FOR UPDATE) lalu pastikan statusnya termasuk `allowed`. */
  private async lockForStatus(tx: Tx, id: string, allowed: ApprovalStatus[]): Promise<StockAdjustmentView> {
    await tx.$queryRaw`SELECT "id" FROM "stock_adjustments" WHERE "id" = ${id}::uuid FOR UPDATE`;
    const doc = await this.findOne(id, tx);
    if (!allowed.includes(doc.status)) throw invalidStatus();
    return doc;
  }

  private async buildLines(
    tx: Tx,
    warehouseId: string,
    inputs: StockAdjustmentLineDto[],
  ): Promise<{ productId: string; systemQty: Prisma.Decimal; countedQty: Prisma.Decimal; differenceQty: Prisma.Decimal; unitCost: Prisma.Decimal }[]> {
    const ids = inputs.map((line) => line.productId);
    if (new Set(ids).size !== ids.length) throw new UnprocessableEntityException('Produk duplikat dalam dokumen');
    const products = await activeProducts(tx, ids, { id: true, avgCost: true });
    const avgOf = new Map(products.map((p) => [p.id, p.avgCost]));
    const balances = await tx.stockBalance.findMany({ where: { warehouseId, productId: { in: ids } } });
    const onHandOf = new Map(balances.map((b) => [b.productId, b.qtyOnHand]));
    return inputs.map((line) => {
      const systemQty = onHandOf.get(line.productId) ?? ZERO;
      const countedQty = new Prisma.Decimal(line.countedQty);
      return {
        productId: line.productId,
        systemQty,
        countedQty,
        differenceQty: countedQty.sub(systemQty),
        unitCost: line.unitCost ? new Prisma.Decimal(line.unitCost) : (avgOf.get(line.productId) ?? ZERO),
      };
    });
  }
}
