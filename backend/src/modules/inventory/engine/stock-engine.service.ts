import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { roundCost, roundMoney } from '../../../common/validation/decimal';
import { Prisma } from '../../../generated/prisma/client';
import type { StockMovementType, StockRefType } from '../../../generated/prisma/enums';
import { RequestContext } from '../../../core/request-context/request-context';
import { InsufficientStockException } from './insufficient-stock.exception';
import { applyOperation, nextAverageCost, type StockOperation } from './stock-math';

export type { StockOperation } from './stock-math';

export type StockReference = { refType: StockRefType; refId: string; refNumber: string; date: Date };

export type AppliedMovement = {
  productId: string;
  warehouseId: string;
  type: StockMovementType;
  qtyChange: Prisma.Decimal;
  qtyOnHandAfter: Prisma.Decimal;
  qtyReservedAfter: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  totalCost: Prisma.Decimal;
  avgCostAfter: Prisma.Decimal;
};

type LockedProduct = { id: string; sku: string; avg_cost: Prisma.Decimal };
type LockedBalance = { id: string; product_id: string; warehouse_id: string; qty_on_hand: Prisma.Decimal; qty_reserved: Prisma.Decimal };
type BalanceSlot = { id: string; onHand: Prisma.Decimal; reserved: Prisma.Decimal; touched: boolean };
/**
 * dbBasisQty: basis moving average dari DB (dibaca malas, sebelum perubahan panggilan ini).
 * basisDelta: perubahan basis oleh operasi sebelumnya dalam panggilan yang sama.
 */
type ProductSlot = { sku: string; avg: Prisma.Decimal; avgChanged: boolean; dbBasisQty: Prisma.Decimal | null; basisDelta: Prisma.Decimal };

const MOVEMENT_TYPE: Record<StockOperation['kind'], StockMovementType> = {
  IN: 'IN',
  OUT: 'OUT',
  COUNT: 'ADJUSTMENT',
  TRANSFER_OUT: 'TRANSFER_OUT',
  TRANSFER_IN: 'TRANSFER_IN',
  RESERVE: 'RESERVE',
  RELEASE: 'RELEASE',
};

const ZERO = new Prisma.Decimal(0);
const pairKey = (productId: string, warehouseId: string): string => `${productId}|${warehouseId}`;

/**
 * Satu-satunya pintu perubahan stok (spec §8.2). Dipanggil di dalam transaksi pemilik dokumen.
 *
 * Kunci: baris `products` (urut id) adalah titik serialisasi semua penulis stok per produk,
 * lalu baris `stock_balances` (urut product_id, warehouse_id), sehingga bebas deadlock.
 *
 * Kontrak transfer: panggil engine SEBELUM mengubah status `stock_transfers`, karena qty
 * berstatus IN_TRANSIT ikut basis moving average (TRANSFER_* tidak mengubah basis itu).
 */
@Injectable()
export class StockEngine {
  async apply(tx: Prisma.TransactionClient, ref: StockReference, ops: readonly StockOperation[]): Promise<AppliedMovement[]> {
    if (ops.length === 0) return [];

    const products = await this.lockProducts(tx, ops);
    const warehouses = await this.loadWarehouses(tx, ops);
    const balances = await this.lockBalances(tx, ops);

    const applied: AppliedMovement[] = [];
    for (const op of ops) {
      const product = products.get(op.productId) as ProductSlot;
      const balance = balances.get(pairKey(op.productId, op.warehouseId)) as BalanceSlot;
      let result;
      try {
        result = applyOperation(balance, op);
      } catch (error: unknown) {
        if (error instanceof InsufficientStockException) {
          throw error.withContext(product.sku, warehouses.get(op.warehouseId) ?? op.warehouseId);
        }
        throw error;
      }
      if (result.qtyChange.isZero()) continue;

      const unitCost = await this.costFor(tx, op, product, result.qtyChange);
      if (op.kind === 'IN' || op.kind === 'OUT' || op.kind === 'COUNT') {
        product.basisDelta = product.basisDelta.add(result.qtyChange);
      }
      balance.onHand = result.onHand;
      balance.reserved = result.reserved;
      balance.touched = true;

      const isReservation = op.kind === 'RESERVE' || op.kind === 'RELEASE';
      applied.push({
        productId: op.productId,
        warehouseId: op.warehouseId,
        type: MOVEMENT_TYPE[op.kind],
        qtyChange: result.qtyChange,
        qtyOnHandAfter: result.onHand,
        qtyReservedAfter: result.reserved,
        unitCost,
        totalCost: isReservation ? ZERO : roundMoney(result.qtyChange.mul(unitCost)),
        avgCostAfter: product.avg,
      });
    }

    await this.persist(tx, ref, applied, products, balances);
    return applied;
  }

  /** HPP satuan movement; untuk barang masuk berbiaya (IN, COUNT positif) sekaligus memperbarui avg. */
  private async costFor(
    tx: Prisma.TransactionClient,
    op: StockOperation,
    product: ProductSlot,
    qtyChange: Prisma.Decimal,
  ): Promise<Prisma.Decimal> {
    const incoming = op.kind === 'IN' || (op.kind === 'COUNT' && qtyChange.gt(0));
    if (!incoming) return product.avg;
    const inCost = roundCost(op.unitCost);
    if (product.dbBasisQty === null) product.dbBasisQty = await this.costBasisQty(tx, op.productId);
    const nextAvg = nextAverageCost(product.dbBasisQty.add(product.basisDelta), product.avg, qtyChange, inCost);
    if (!nextAvg.eq(product.avg)) {
      product.avg = nextAvg;
      product.avgChanged = true;
    }
    return inCost;
  }

  /** Basis moving average: Σ onHand semua gudang + qty transfer yang masih IN_TRANSIT. */
  private async costBasisQty(tx: Prisma.TransactionClient, productId: string): Promise<Prisma.Decimal> {
    const rows = await tx.$queryRaw<{ qty: Prisma.Decimal }[]>`
      SELECT
        COALESCE((SELECT SUM("qty_on_hand") FROM "stock_balances" WHERE "product_id" = ${productId}::uuid), 0)
        + COALESCE((
            SELECT SUM(l."base_qty")
            FROM "stock_transfer_lines" l
            JOIN "stock_transfers" t ON t."id" = l."stock_transfer_id"
            WHERE l."product_id" = ${productId}::uuid AND t."status" = 'IN_TRANSIT' AND t."deleted_at" IS NULL
          ), 0) AS "qty"`;
    return new Prisma.Decimal(rows[0]?.qty ?? 0);
  }

  private async lockProducts(tx: Prisma.TransactionClient, ops: readonly StockOperation[]): Promise<Map<string, ProductSlot>> {
    const ids = [...new Set(ops.map((op) => op.productId))].sort();
    const rows = await tx.$queryRaw<LockedProduct[]>`
      SELECT "id", "sku", "avg_cost" FROM "products"
      WHERE "id" = ANY(${ids}::uuid[]) AND "deleted_at" IS NULL
      ORDER BY "id" FOR UPDATE`;
    if (rows.length !== ids.length) throw new UnprocessableEntityException('Produk tidak ditemukan');
    return new Map(
      rows.map((row) => [row.id, { sku: row.sku, avg: new Prisma.Decimal(row.avg_cost), avgChanged: false, dbBasisQty: null, basisDelta: ZERO }]),
    );
  }

  private async loadWarehouses(tx: Prisma.TransactionClient, ops: readonly StockOperation[]): Promise<Map<string, string>> {
    const ids = [...new Set(ops.map((op) => op.warehouseId))];
    const rows = await tx.warehouse.findMany({
      where: { id: { in: ids }, deletedAt: null, isActive: true },
      select: { id: true, code: true },
    });
    if (rows.length !== ids.length) throw new UnprocessableEntityException('Gudang tidak ditemukan atau tidak aktif');
    return new Map(rows.map((row) => [row.id, row.code]));
  }

  private async lockBalances(tx: Prisma.TransactionClient, ops: readonly StockOperation[]): Promise<Map<string, BalanceSlot>> {
    const pairs = [...new Map(ops.map((op) => [pairKey(op.productId, op.warehouseId), op])).values()].sort((a, b) =>
      pairKey(a.productId, a.warehouseId) < pairKey(b.productId, b.warehouseId) ? -1 : 1,
    );
    const productIds = pairs.map((p) => p.productId);
    const warehouseIds = pairs.map((p) => p.warehouseId);
    await tx.$executeRaw`
      INSERT INTO "stock_balances" ("id", "product_id", "warehouse_id", "qty_on_hand", "qty_reserved", "updated_at")
      SELECT gen_random_uuid(), t.p, t.w, 0, 0, now()
      FROM unnest(${productIds}::uuid[], ${warehouseIds}::uuid[]) AS t(p, w)
      ON CONFLICT ("product_id", "warehouse_id") DO NOTHING`;
    const rows = await tx.$queryRaw<LockedBalance[]>`
      SELECT b."id", b."product_id", b."warehouse_id", b."qty_on_hand", b."qty_reserved"
      FROM "stock_balances" b
      JOIN unnest(${productIds}::uuid[], ${warehouseIds}::uuid[]) AS t(p, w)
        ON b."product_id" = t.p AND b."warehouse_id" = t.w
      ORDER BY b."product_id", b."warehouse_id"
      FOR UPDATE OF b`;
    return new Map(
      rows.map((row) => [
        pairKey(row.product_id, row.warehouse_id),
        {
          id: row.id,
          onHand: new Prisma.Decimal(row.qty_on_hand),
          reserved: new Prisma.Decimal(row.qty_reserved),
          touched: false,
        },
      ]),
    );
  }

  private async persist(
    tx: Prisma.TransactionClient,
    ref: StockReference,
    applied: AppliedMovement[],
    products: Map<string, ProductSlot>,
    balances: Map<string, BalanceSlot>,
  ): Promise<void> {
    for (const balance of balances.values()) {
      if (!balance.touched) continue;
      await tx.stockBalance.update({
        where: { id: balance.id },
        data: { qtyOnHand: balance.onHand, qtyReserved: balance.reserved },
      });
    }
    for (const [id, product] of products) {
      if (product.avgChanged) await tx.product.update({ where: { id }, data: { avgCost: product.avg } });
    }
    if (applied.length === 0) return;

    // createdAt eksplisit & monoton per produk (di bawah kunci produk) agar urutan kartu stok stabil.
    const latest = await tx.stockMovement.aggregate({
      where: { productId: { in: [...products.keys()] } },
      _max: { createdAt: true },
    });
    const base = Math.max(Date.now(), (latest._max.createdAt?.getTime() ?? 0) + 1);
    const createdById = RequestContext.get()?.userId ?? null;
    await tx.stockMovement.createMany({
      data: applied.map((m, index) => ({
        productId: m.productId,
        warehouseId: m.warehouseId,
        type: m.type,
        qtyChange: m.qtyChange,
        qtyOnHandAfter: m.qtyOnHandAfter,
        qtyReservedAfter: m.qtyReservedAfter,
        unitCost: m.unitCost,
        totalCost: m.totalCost,
        avgCostAfter: m.avgCostAfter,
        refType: ref.refType,
        refId: ref.refId,
        refNumber: ref.refNumber,
        movementDate: ref.date,
        createdAt: new Date(base + index),
        createdById,
      })),
    });
  }
}
