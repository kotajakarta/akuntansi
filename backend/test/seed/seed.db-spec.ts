import type { Prisma, PrismaClient } from '../../src/generated/prisma/client';
import { COA_TEMPLATE } from '../../prisma/seed-data/coa';
import { runSeed } from '../../prisma/seed-runner';
import { createTestPrisma, withRollback } from '../helpers/prisma-test-client';

const tag = `t${Date.now().toString(36)}`;
// Username/email unik agar tidak bentrok dengan admin asli di DB (test berjalan di DB aplikasi, spec §5).
const admin = { username: `${tag}-admin`, email: `${tag}@contoh.co.id`, password: 'kata-sandi-kuat-123' };
const now = new Date('2026-12-21T00:00:00Z');

/**
 * Menyembunyikan SUPER_ADMIN yang sudah ada (soft delete) di dalam transaksi
 * test yang akan di-rollback, agar perilaku "buat admin bila belum ada" teruji
 * walau DB sudah di-seed.
 */
async function hideExistingAdmins(tx: Prisma.TransactionClient): Promise<void> {
  await tx.user.updateMany({ where: { roles: { has: 'SUPER_ADMIN' }, deletedAt: null }, data: { deletedAt: now } });
}

describe('runSeed', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = createTestPrisma();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('dua kali dijalankan menghasilkan jumlah baris yang sama', async () => {
    await withRollback(prisma, async (tx) => {
      await hideExistingAdmins(tx);
      const first = await runSeed(tx, admin, now);
      const second = await runSeed(tx, admin, now);
      expect(first.adminCreated).toBe(true);
      expect(second).toEqual({ ...first, adminCreated: false });
      expect(await tx.account.count({ where: { deletedAt: null } })).toBe(COA_TEMPLATE.length);
      expect(await tx.fiscalPeriod.count({ where: { year: 2026 } })).toBe(12);
      expect(await tx.accountMapping.count()).toBe(12);
    });
  });

  it('tidak menimpa pengaturan perusahaan dan nama akun yang sudah diubah', async () => {
    await withRollback(prisma, async (tx) => {
      await runSeed(tx, admin, now);
      await tx.companySetting.update({ where: { id: 1 }, data: { name: 'PT Contoh Jaya' } });
      await tx.account.updateMany({ where: { code: '1-1100', deletedAt: null }, data: { name: 'Kas Besar' } });
      await runSeed(tx, admin, now);
      expect((await tx.companySetting.findUniqueOrThrow({ where: { id: 1 } })).name).toBe('PT Contoh Jaya');
      expect((await tx.account.findFirstOrThrow({ where: { code: '1-1100', deletedAt: null } })).name).toBe('Kas Besar');
    });
  });

  it('menghubungkan pengaturan perusahaan ke tarif PPN default dan akun ke induknya', async () => {
    await withRollback(prisma, async (tx) => {
      await runSeed(tx, admin, now);
      const setting = await tx.companySetting.findUniqueOrThrow({ where: { id: 1 }, include: { defaultTaxRate: true } });
      expect(setting.name).toBe('Nama Perusahaan Anda');
      expect(setting.defaultTaxRate?.code).toBe('PPN12_DPP1112');
      const kas = await tx.account.findFirstOrThrow({ where: { code: '1-1100' }, include: { parent: true } });
      expect(kas.parent?.code).toBe('1-1000');
      const mapping = await tx.accountMapping.findUniqueOrThrow({ where: { key: 'GRNI' }, include: { account: true } });
      expect(mapping.account.code).toBe('2-1200');
    });
  });

  it('menyimpan password admin sebagai hash argon2id dengan role SUPER_ADMIN', async () => {
    await withRollback(prisma, async (tx) => {
      await hideExistingAdmins(tx);
      await runSeed(tx, admin, now);
      const user = await tx.user.findUniqueOrThrow({ where: { username: admin.username } });
      expect(user.passwordHash.startsWith('$argon2id$')).toBe(true);
      expect(user.passwordHash).not.toContain(admin.password);
      expect(user.roles).toEqual(['SUPER_ADMIN']);
    });
  });

  it('seed membuat kas/bank KAS dan BANK yang terhubung ke 1-1100/1-1200; seed kedua tidak menduplikasi', async () => {
    await withRollback(prisma, async (tx) => {
      await runSeed(tx, admin, now);
      const countAfterFirst = await tx.cashBankAccount.count({ where: { deletedAt: null } });
      await runSeed(tx, admin, now);
      expect(await tx.cashBankAccount.count({ where: { deletedAt: null } })).toBe(countAfterFirst);
      const kas = await tx.cashBankAccount.findFirstOrThrow({ where: { code: 'KAS', deletedAt: null }, include: { account: true } });
      const bank = await tx.cashBankAccount.findFirstOrThrow({ where: { code: 'BANK', deletedAt: null }, include: { account: true } });
      expect(kas.account.code).toBe('1-1100');
      expect(bank.account.code).toBe('1-1200');
    });
  });
});
