import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { Prisma } from '../../src/generated/prisma/client';
import { InsufficientStockException } from '../../src/modules/inventory/engine/insufficient-stock.exception';
import { StockEngine, type StockOperation } from '../../src/modules/inventory/engine/stock-engine.service';
import { seedStock } from '../helpers/inventory-fixtures';
import { createTestProduct, createTestWarehouse, softDeleteTagged } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';

// Data committed (konkurensi butuh transaksi terpisah). Master di-soft-delete di afterAll;
// kartu stok & saldo tertinggal sesuai spec §5.
const d = (v: number): Prisma.Decimal => new Prisma.Decimal(v);
const TX_OPTIONS = { maxWait: 30_000, timeout: 30_000 };

describe('StockEngine — konkurensi', () => {
  let prisma: PrismaClient;
  const engine = new StockEngine();
  const products: string[] = [];
  const warehouses: string[] = [];

  const applyInTx = (ops: StockOperation[]): Promise<unknown> =>
    prisma.$transaction(
      (tx) => engine.apply(tx, { refType: 'STOCK_ADJUSTMENT', refId: randomUUID(), refNumber: 'TEST-CONC', date: new Date() }, ops),
      TX_OPTIONS,
    );

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    await softDeleteTagged(prisma, { products, warehouses });
    await prisma.$disconnect();
  });

  async function fixture(qty: string): Promise<{ productId: string; warehouseId: string }> {
    const p = await createTestProduct(prisma);
    const w = await createTestWarehouse(prisma);
    products.push(p.id);
    warehouses.push(w.id);
    if (qty !== '0') await seedStock(engine, prisma, p.id, w.id, qty, '1000');
    return { productId: p.id, warehouseId: w.id };
  }

  it('20 OUT paralel @1 dari stok 10 → tepat 10 sukses, onHand akhir 0, 10 movement OUT', async () => {
    const { productId, warehouseId } = await fixture('10');
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () => applyInTx([{ kind: 'OUT', productId, warehouseId, qty: d(1) }])),
    );
    const ok = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(ok).toHaveLength(10);
    expect(failed).toHaveLength(10);
    expect(failed.every((r) => r.reason instanceof InsufficientStockException)).toBe(true);
    const balance = await prisma.stockBalance.findUniqueOrThrow({ where: { productId_warehouseId: { productId, warehouseId } } });
    expect(balance.qtyOnHand.toString()).toBe('0');
    expect(await prisma.stockMovement.count({ where: { productId, type: 'OUT' } })).toBe(10);
  });

  it('15 RESERVE paralel @1 dari stok 10 → reserved akhir 10', async () => {
    const { productId, warehouseId } = await fixture('10');
    const results = await Promise.allSettled(
      Array.from({ length: 15 }, () => applyInTx([{ kind: 'RESERVE', productId, warehouseId, qty: d(1) }])),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(10);
    const balance = await prisma.stockBalance.findUniqueOrThrow({ where: { productId_warehouseId: { productId, warehouseId } } });
    expect(balance.qtyReserved.toString()).toBe('10');
  });

  it('transaksi [A,B] dan [B,A] paralel ×10 → semua sukses tanpa deadlock; avg tetap konsisten', async () => {
    const a = await fixture('0');
    const b = await fixture('0');
    const inOp = (t: { productId: string; warehouseId: string }): StockOperation => ({ kind: 'IN', ...t, qty: d(1), unitCost: d(1000) });
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, (_, i) => applyInTx(i % 2 === 0 ? [inOp(a), inOp(b)] : [inOp(b), inOp(a)])),
    );
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(rejected.map((r) => String(r.reason))).toEqual([]);
    for (const t of [a, b]) {
      const balance = await prisma.stockBalance.findUniqueOrThrow({ where: { productId_warehouseId: t } });
      expect(balance.qtyOnHand.toString()).toBe('20');
      const product = await prisma.product.findUniqueOrThrow({ where: { id: t.productId } });
      expect(product.avgCost.toString()).toBe('1000');
    }
  });
});
