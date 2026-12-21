import { randomUUID } from 'node:crypto';
import { UnprocessableEntityException } from '@nestjs/common';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { Prisma } from '../../src/generated/prisma/client';
import { InsufficientStockException } from '../../src/modules/inventory/engine/insufficient-stock.exception';
import { StockEngine, type StockReference } from '../../src/modules/inventory/engine/stock-engine.service';
import { seedStock } from '../helpers/inventory-fixtures';
import { createTestProduct, createTestWarehouse, testTag } from '../helpers/master-fixtures';
import { createTestPrisma, withRollback } from '../helpers/prisma-test-client';

const d = (v: string | number): Prisma.Decimal => new Prisma.Decimal(v);
const ref = (refNumber = 'TEST-REF'): StockReference => ({
  refType: 'STOCK_ADJUSTMENT',
  refId: randomUUID(),
  refNumber,
  date: new Date(),
});

async function balance(tx: Prisma.TransactionClient, productId: string, warehouseId: string): Promise<{ onHand: string; reserved: string }> {
  const b = await tx.stockBalance.findUniqueOrThrow({ where: { productId_warehouseId: { productId, warehouseId } } });
  return { onHand: b.qtyOnHand.toString(), reserved: b.qtyReserved.toString() };
}

async function captureError(fn: () => Promise<unknown>): Promise<unknown> {
  try {
    await fn();
  } catch (error: unknown) {
    return error;
  }
  throw new Error('diharapkan melempar error');
}

describe('StockEngine', () => {
  let prisma: PrismaClient;
  const engine = new StockEngine();

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('IN dua gudang memperbarui avg lintas gudang', async () => {
    await withRollback(prisma, async (tx) => {
      const p = await createTestProduct(tx);
      const a = await createTestWarehouse(tx);
      const b = await createTestWarehouse(tx);
      await engine.apply(tx, ref(), [{ kind: 'IN', productId: p.id, warehouseId: a.id, qty: d(10), unitCost: d(1000) }]);
      const [m] = await engine.apply(tx, ref(), [{ kind: 'IN', productId: p.id, warehouseId: b.id, qty: d(10), unitCost: d(2000) }]);
      expect(m?.avgCostAfter.toString()).toBe('1500');
      expect(m?.qtyOnHandAfter.toString()).toBe('10');
      expect(m?.type).toBe('IN');
      const product = await tx.product.findUniqueOrThrow({ where: { id: p.id } });
      expect(product.avgCost.toString()).toBe('1500');
      const rows = await tx.stockMovement.findMany({ where: { productId: p.id }, orderBy: { createdAt: 'asc' } });
      expect(rows.map((r) => r.avgCostAfter.toString())).toEqual(['1000', '1500']);
    });
  });

  it('OUT memakai avg sebagai unitCost dan totalCost bertanda', async () => {
    await withRollback(prisma, async (tx) => {
      const p = await createTestProduct(tx);
      const a = await createTestWarehouse(tx);
      const b = await createTestWarehouse(tx);
      await seedStock(engine, tx, p.id, a.id, '10', '1000');
      await seedStock(engine, tx, p.id, b.id, '10', '2000');
      const [m] = await engine.apply(tx, ref('DO-TEST'), [{ kind: 'OUT', productId: p.id, warehouseId: a.id, qty: d(4) }]);
      expect(m?.unitCost.toString()).toBe('1500');
      expect(m?.totalCost.toString()).toBe('-6000');
      expect(m?.qtyChange.toString()).toBe('-4');
      expect(await balance(tx, p.id, a.id)).toEqual({ onHand: '6', reserved: '0' });
      const row = await tx.stockMovement.findFirstOrThrow({ where: { productId: p.id, refNumber: 'DO-TEST' } });
      expect(row.type).toBe('OUT');
      expect(row.qtyOnHandAfter.toString()).toBe('6');
    });
  });

  it('stok kurang → InsufficientStock dengan SKU & kode gudang, tanpa movement/perubahan saldo', async () => {
    await withRollback(prisma, async (tx) => {
      const p = await createTestProduct(tx);
      const a = await createTestWarehouse(tx);
      await seedStock(engine, tx, p.id, a.id, '3', '1000');
      const error = await captureError(() =>
        engine.apply(tx, ref(), [
          { kind: 'OUT', productId: p.id, warehouseId: a.id, qty: d(2) },
          { kind: 'OUT', productId: p.id, warehouseId: a.id, qty: d(2) },
        ]),
      );
      expect(error).toBeInstanceOf(InsufficientStockException);
      const body = (error as InsufficientStockException).getResponse() as { errors: { field: string; messages: string[] }[] };
      expect(body.errors[0]?.field).toBe(p.sku);
      expect(body.errors[0]?.messages[0]).toBe(`${a.code}: tersedia 1, diminta 2`);
      expect(await tx.stockMovement.count({ where: { productId: p.id } })).toBe(1);
      expect(await balance(tx, p.id, a.id)).toEqual({ onHand: '3', reserved: '0' });
    });
  });

  it('RESERVE mengurangi available; OUT biasa melebihi available ditolak; OUT fromReserved boleh', async () => {
    await withRollback(prisma, async (tx) => {
      const p = await createTestProduct(tx);
      const a = await createTestWarehouse(tx);
      await seedStock(engine, tx, p.id, a.id, '10', '500');
      const [r] = await engine.apply(tx, ref(), [{ kind: 'RESERVE', productId: p.id, warehouseId: a.id, qty: d(8) }]);
      expect(r?.type).toBe('RESERVE');
      expect(r?.totalCost.toString()).toBe('0');
      expect(r?.qtyReservedAfter.toString()).toBe('8');
      await expect(engine.apply(tx, ref(), [{ kind: 'OUT', productId: p.id, warehouseId: a.id, qty: d(3) }])).rejects.toBeInstanceOf(
        InsufficientStockException,
      );
      await engine.apply(tx, ref(), [{ kind: 'OUT', productId: p.id, warehouseId: a.id, qty: d(8), fromReserved: true }]);
      expect(await balance(tx, p.id, a.id)).toEqual({ onHand: '2', reserved: '0' });
    });
  });

  it('COUNT menghasilkan ADJUSTMENT bertanda; COUNT positif memakai unitCost op untuk avg; selisih 0 tanpa movement', async () => {
    await withRollback(prisma, async (tx) => {
      const p = await createTestProduct(tx);
      const a = await createTestWarehouse(tx);
      await seedStock(engine, tx, p.id, a.id, '10', '1000');
      const [loss] = await engine.apply(tx, ref(), [{ kind: 'COUNT', productId: p.id, warehouseId: a.id, countedQty: d(8), unitCost: d(9999) }]);
      expect(loss?.type).toBe('ADJUSTMENT');
      expect(loss?.qtyChange.toString()).toBe('-2');
      expect(loss?.unitCost.toString()).toBe('1000');
      expect(loss?.totalCost.toString()).toBe('-2000');
      const [gain] = await engine.apply(tx, ref(), [{ kind: 'COUNT', productId: p.id, warehouseId: a.id, countedQty: d(10), unitCost: d(2000) }]);
      expect(gain?.qtyChange.toString()).toBe('2');
      expect(gain?.avgCostAfter.toString()).toBe('1200');
      expect(gain?.totalCost.toString()).toBe('4000');
      const none = await engine.apply(tx, ref(), [{ kind: 'COUNT', productId: p.id, warehouseId: a.id, countedQty: d(10), unitCost: d(1) }]);
      expect(none).toEqual([]);
    });
  });

  it('produk soft-deleted atau gudang nonaktif → 422', async () => {
    await withRollback(prisma, async (tx) => {
      const p = await createTestProduct(tx);
      const a = await createTestWarehouse(tx);
      const off = await createTestWarehouse(tx, { isActive: false });
      await expect(
        engine.apply(tx, ref(), [{ kind: 'IN', productId: p.id, warehouseId: off.id, qty: d(1), unitCost: d(1) }]),
      ).rejects.toThrow('Gudang tidak ditemukan atau tidak aktif');
      await tx.product.update({ where: { id: p.id }, data: { deletedAt: new Date() } });
      const error = await captureError(() =>
        engine.apply(tx, ref(), [{ kind: 'IN', productId: p.id, warehouseId: a.id, qty: d(1), unitCost: d(1) }]),
      );
      expect(error).toBeInstanceOf(UnprocessableEntityException);
      expect((error as Error).message).toBe('Produk tidak ditemukan');
    });
  });

  it('qty dalam perjalanan ikut qtyTotal saat menghitung avg', async () => {
    await withRollback(prisma, async (tx) => {
      const p = await createTestProduct(tx);
      const a = await createTestWarehouse(tx);
      const b = await createTestWarehouse(tx);
      await seedStock(engine, tx, p.id, a.id, '10', '1000');
      await tx.stockTransfer.create({
        data: {
          number: `TRF-${testTag()}`,
          date: new Date(),
          fromWarehouseId: a.id,
          toWarehouseId: b.id,
          status: 'IN_TRANSIT',
          lines: { create: [{ productId: p.id, uomId: p.baseUomId, conversionFactor: d(1), qty: d(10), baseQty: d(10) }] },
        },
      });
      await engine.apply(tx, ref(), [{ kind: 'TRANSFER_OUT', productId: p.id, warehouseId: a.id, qty: d(10) }]);
      const [m] = await engine.apply(tx, ref(), [{ kind: 'IN', productId: p.id, warehouseId: b.id, qty: d(10), unitCost: d(2000) }]);
      expect(m?.avgCostAfter.toString()).toBe('1500');
    });
  });

  it('beberapa operasi produk yang sama dalam satu panggilan diproses berurutan', async () => {
    await withRollback(prisma, async (tx) => {
      const p = await createTestProduct(tx);
      const a = await createTestWarehouse(tx);
      const b = await createTestWarehouse(tx);
      const moves = await engine.apply(tx, ref(), [
        { kind: 'IN', productId: p.id, warehouseId: a.id, qty: d(5), unitCost: d(100) },
        { kind: 'TRANSFER_OUT', productId: p.id, warehouseId: a.id, qty: d(2) },
        { kind: 'TRANSFER_IN', productId: p.id, warehouseId: b.id, qty: d(2) },
      ]);
      expect(moves.map((m) => [m.type, m.qtyOnHandAfter.toString(), m.unitCost.toString()])).toEqual([
        ['IN', '5', '100'],
        ['TRANSFER_OUT', '3', '100'],
        ['TRANSFER_IN', '2', '100'],
      ]);
    });
  });

  it('OUT lalu IN dalam satu panggilan memakai basis qty setelah OUT', async () => {
    await withRollback(prisma, async (tx) => {
      const p = await createTestProduct(tx);
      const a = await createTestWarehouse(tx);
      const b = await createTestWarehouse(tx);
      await seedStock(engine, tx, p.id, a.id, '10', '1000');
      await seedStock(engine, tx, p.id, b.id, '10', '2000');
      const moves = await engine.apply(tx, ref(), [
        { kind: 'OUT', productId: p.id, warehouseId: a.id, qty: d(4) },
        { kind: 'IN', productId: p.id, warehouseId: b.id, qty: d(4), unitCost: d(3000) },
      ]);
      // basis setelah OUT = 16 @1500 → (16×1500 + 4×3000) / 20 = 1800
      expect(moves[1]?.avgCostAfter.toString()).toBe('1800');
    });
  });
});
