import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { Prisma } from '../../src/generated/prisma/client';
import type { StockEngine } from '../../src/modules/inventory/engine/stock-engine.service';

type Db = PrismaClient | Prisma.TransactionClient;

/** Stok awal untuk test lewat StockEngine (ref OPENING), bukan tulis langsung ke saldo. */
export async function seedStock(
  engine: StockEngine,
  db: Db,
  productId: string,
  warehouseId: string,
  qty: string,
  unitCost: string,
): Promise<void> {
  const run = (tx: Prisma.TransactionClient): Promise<unknown> =>
    engine.apply(tx, { refType: 'OPENING', refId: randomUUID(), refNumber: 'TEST-OPENING', date: new Date() }, [
      { kind: 'IN', productId, warehouseId, qty: new Prisma.Decimal(qty), unitCost: new Prisma.Decimal(unitCost) },
    ]);
  if ('$transaction' in db) {
    await db.$transaction(run);
  } else {
    await run(db);
  }
}
