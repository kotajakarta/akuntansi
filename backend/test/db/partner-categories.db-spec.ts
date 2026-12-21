import type { PrismaClient } from '../../src/generated/prisma/client';
import { createTestPrisma, withRollback } from '../helpers/prisma-test-client';

const tag = `PC${Date.now().toString(36)}`.toUpperCase();

describe('partner_categories (DB)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('kode sama boleh di tipe berbeda', async () => {
    await withRollback(prisma, async (tx) => {
      await tx.partnerCategory.create({ data: { type: 'CUSTOMER', code: `${tag}-A`, name: 'Retail' } });
      await expect(
        tx.partnerCategory.create({ data: { type: 'SUPPLIER', code: `${tag}-A`, name: 'Retail' } }),
      ).resolves.toMatchObject({ type: 'SUPPLIER' });
    });
  });

  it('kode sama di tipe sama ditolak (P2002)', async () => {
    await withRollback(prisma, async (tx) => {
      await tx.partnerCategory.create({ data: { type: 'CUSTOMER', code: `${tag}-B`, name: 'Grosir' } });
      // Query terakhir di transaksi ini: error unik membatalkan transaksi Postgres.
      await expect(
        tx.partnerCategory.create({ data: { type: 'CUSTOMER', code: `${tag}-B`, name: 'Grosir 2' } }),
      ).rejects.toMatchObject({ code: 'P2002' });
    });
  });

  it('kode boleh dipakai ulang setelah soft delete', async () => {
    await withRollback(prisma, async (tx) => {
      const first = await tx.partnerCategory.create({ data: { type: 'SUPPLIER', code: `${tag}-C`, name: 'Jasa' } });
      await tx.partnerCategory.update({ where: { id: first.id }, data: { deletedAt: new Date() } });
      await expect(
        tx.partnerCategory.create({ data: { type: 'SUPPLIER', code: `${tag}-C`, name: 'Jasa' } }),
      ).resolves.toMatchObject({ code: `${tag}-C` });
    });
  });

  it('customer & supplier menyimpan partnerCategoryId', async () => {
    await withRollback(prisma, async (tx) => {
      const cc = await tx.partnerCategory.create({ data: { type: 'CUSTOMER', code: `${tag}-D`, name: 'Distributor' } });
      const sc = await tx.partnerCategory.create({ data: { type: 'SUPPLIER', code: `${tag}-D`, name: 'Bahan Baku' } });
      const customer = await tx.customer.create({
        data: { code: `${tag}-CUST`, name: 'Toko', partnerCategoryId: cc.id },
        include: { partnerCategory: true },
      });
      const supplier = await tx.supplier.create({
        data: { code: `${tag}-SUP`, name: 'PT Pemasok', partnerCategoryId: sc.id },
        include: { partnerCategory: true },
      });
      expect(customer.partnerCategory?.name).toBe('Distributor');
      expect(supplier.partnerCategory?.name).toBe('Bahan Baku');
    });
  });
});
