import { randomUUID } from 'node:crypto';
import type { Prisma, PrismaClient } from '../../src/generated/prisma/client';
import { createTestPrisma, withRollback } from '../helpers/prisma-test-client';

type Tx = Prisma.TransactionClient;

const tag = `T${Date.now().toString(36)}`;

async function seedMinimalStock(
  tx: Tx,
): Promise<{ productId: string; warehouseId: string; uomId: string }> {
  const uom = await tx.uom.create({ data: { code: `${tag}-PCS`, name: 'Pcs' } });
  const warehouse = await tx.warehouse.create({ data: { code: `${tag}-WH`, name: 'Gudang Test' } });
  const product = await tx.product.create({
    data: { sku: `${tag}-SKU`, name: 'Produk Test', baseUomId: uom.id },
  });
  return { productId: product.id, warehouseId: warehouse.id, uomId: uom.id };
}

async function insertMovement(tx: Tx, productId: string, warehouseId: string): Promise<string> {
  const movement = await tx.stockMovement.create({
    data: {
      productId,
      warehouseId,
      type: 'IN',
      qtyChange: 1,
      qtyOnHandAfter: 1,
      qtyReservedAfter: 0,
      unitCost: 1000,
      totalCost: 1000,
      avgCostAfter: 1000,
      refType: 'OPENING',
      refId: randomUUID(),
      refNumber: `${tag}-OPEN`,
      movementDate: new Date(),
    },
  });
  return movement.id;
}

async function insertJournal(tx: Tx): Promise<{ entryId: string; accountId: string }> {
  const period = await tx.fiscalPeriod.upsert({
    where: { year_month: { year: 1999, month: 1 } },
    update: {},
    create: { year: 1999, month: 1 },
  });
  const account = await tx.account.create({
    data: { code: `${tag}-ACC`, name: 'Akun Test', type: 'ASSET', normalBalance: 'DEBIT', isPostable: true },
  });
  const entry = await tx.journalEntry.create({
    data: { number: `${tag}-JV`, date: new Date(), source: 'MANUAL', fiscalPeriodId: period.id },
  });
  return { entryId: entry.id, accountId: account.id };
}

describe('pengaman tingkat database', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('menolak qty_on_hand negatif', async () => {
    await withRollback(prisma, async (tx) => {
      const { productId, warehouseId } = await seedMinimalStock(tx);
      await expect(
        tx.stockBalance.create({ data: { productId, warehouseId, qtyOnHand: -1 } }),
      ).rejects.toThrow(/check constraint/i);
    });
  });

  it('menolak qty_reserved > qty_on_hand', async () => {
    await withRollback(prisma, async (tx) => {
      const { productId, warehouseId } = await seedMinimalStock(tx);
      await expect(
        tx.stockBalance.create({ data: { productId, warehouseId, qtyOnHand: 5, qtyReserved: 6 } }),
      ).rejects.toThrow(/check constraint/i);
    });
  });

  it('menolak UPDATE stock_movements', async () => {
    await withRollback(prisma, async (tx) => {
      const { productId, warehouseId } = await seedMinimalStock(tx);
      const id = await insertMovement(tx, productId, warehouseId);
      await expect(
        tx.$executeRaw`UPDATE "stock_movements" SET "qty_change" = 99 WHERE "id" = ${id}::uuid`,
      ).rejects.toThrow(/append-only table: UPDATE on stock_movements/);
    });
  });

  it('menolak DELETE journal_lines', async () => {
    await withRollback(prisma, async (tx) => {
      const { entryId, accountId } = await insertJournal(tx);
      const line = await tx.journalLine.create({
        data: { journalEntryId: entryId, accountId, debit: 10 },
      });
      await expect(
        tx.$executeRaw`DELETE FROM "journal_lines" WHERE "id" = ${line.id}::uuid`,
      ).rejects.toThrow(/append-only table: DELETE on journal_lines/);
    });
  });

  it('menolak journal_line dengan debit dan kredit sama-sama > 0', async () => {
    await withRollback(prisma, async (tx) => {
      const { entryId, accountId } = await insertJournal(tx);
      await expect(
        tx.journalLine.create({ data: { journalEntryId: entryId, accountId, debit: 10, credit: 10 } }),
      ).rejects.toThrow(/check constraint/i);
    });
  });

  it('menolak SKU sama bila keduanya aktif', async () => {
    await withRollback(prisma, async (tx) => {
      const { uomId } = await seedMinimalStock(tx);
      await tx.product.create({ data: { sku: `${tag}-DUP`, name: 'A', baseUomId: uomId } });
      await expect(
        tx.product.create({ data: { sku: `${tag}-DUP`, name: 'B', baseUomId: uomId } }),
      ).rejects.toThrow(/unique/i);
    });
  });

  it('mengizinkan SKU dipakai ulang bila yang lama sudah soft-deleted', async () => {
    await withRollback(prisma, async (tx) => {
      const { uomId } = await seedMinimalStock(tx);
      await tx.product.create({
        data: { sku: `${tag}-REUSE`, name: 'Lama', baseUomId: uomId, deletedAt: new Date() },
      });
      await expect(
        tx.product.create({ data: { sku: `${tag}-REUSE`, name: 'Baru', baseUomId: uomId } }),
      ).resolves.toMatchObject({ sku: `${tag}-REUSE` });
    });
  });
});
