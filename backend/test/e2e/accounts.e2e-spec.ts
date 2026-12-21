import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { testTag } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';

type AccountBody = {
  id: string;
  code: string;
  name: string;
  type: string;
  normalBalance: string;
  parentId: string | null;
  isPostable: boolean;
  isActive: boolean;
  hasJournals: boolean;
};

describe('bagan akun (COA) & pemetaan akun', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let finance: Session;
  let sales: Session;
  const users: string[] = [];
  const accounts: string[] = [];
  const journals: string[] = [];
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const http = () => request(app.getHttpServer());

  const createAccount = async (body: Record<string, unknown>, session: Session = finance) => {
    const res = await http().post('/api/v1/accounts').set(auth(session)).send(body);
    if (res.status === 201) accounts.push(res.body.data.id as string);
    return res;
  };
  const header = async (type = 'ASSET'): Promise<AccountBody> => {
    const res = await createAccount({ code: testTag(), name: 'Header Uji', type, isPostable: false });
    expect(res.status).toBe(201);
    return res.body.data as AccountBody;
  };
  const postable = async (parentId?: string, type = 'ASSET'): Promise<AccountBody> => {
    const res = await createAccount({ code: testTag(), name: 'Akun Uji', type, isPostable: true, parentId });
    expect(res.status).toBe(201);
    return res.body.data as AccountBody;
  };
  /** Jurnal seimbang Rp1 ke akun uji lawan, agar akun dianggap "berjurnal" tanpa menyentuh akun seed. */
  const addJournalLine = async (accountId: string): Promise<void> => {
    const period = await prisma.fiscalPeriod.findFirstOrThrow({ select: { id: true } });
    const contra = await postable();
    const entry = await prisma.journalEntry.create({
      data: {
        number: `JU-${testTag()}`,
        date: new Date(),
        source: 'MANUAL',
        fiscalPeriodId: period.id,
        lines: { create: [{ accountId, debit: 1 }, { accountId: contra.id, credit: 1 }] },
      },
    });
    journals.push(entry.id);
  };

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    finance = await sessionFor(app, prisma, ['FINANCE'], users);
    sales = await sessionFor(app, prisma, ['SALES'], users);
  });

  afterAll(async () => {
    const now = new Date();
    if (journals.length > 0) await prisma.journalEntry.updateMany({ where: { id: { in: journals } }, data: { deletedAt: now } });
    if (accounts.length > 0) await prisma.account.updateMany({ where: { id: { in: accounts }, deletedAt: null }, data: { deletedAt: now } });
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  describe('akun', () => {
    it('FINANCE membuat header + anak; saldo normal default dari tipe; GET memuat field baru', async () => {
      const h = await header('LIABILITY');
      expect(h).toMatchObject({ type: 'LIABILITY', normalBalance: 'CREDIT', isPostable: false, isActive: true, parentId: null });
      const code = testTag();
      const child = await createAccount({ code: code.toLowerCase(), name: 'Hutang Uji', type: 'LIABILITY', isPostable: true, parentId: h.id });
      expect(child.status).toBe(201);
      expect(child.body.data).toMatchObject({ code, normalBalance: 'CREDIT', parentId: h.id, hasJournals: false });

      const list = await http().get('/api/v1/accounts').set(auth(finance)).expect(200);
      const found = (list.body.data as AccountBody[]).find((a) => a.code === code);
      expect(found).toMatchObject({ parentId: h.id, normalBalance: 'CREDIT', hasJournals: false });
    });

    it('kode duplikat → 409; kode akun terhapus boleh dipakai ulang', async () => {
      const a = await postable();
      expect((await createAccount({ code: a.code, name: 'Dup', type: 'ASSET', isPostable: true })).status).toBe(409);
      await http().delete(`/api/v1/accounts/${a.id}`).set(auth(finance)).expect(200);
      expect((await createAccount({ code: a.code, name: 'Ulang', type: 'ASSET', isPostable: true })).status).toBe(201);
    });

    it('induk akun posting / tipe beda / siklik → 422', async () => {
      const p = await postable();
      expect((await createAccount({ code: testTag(), name: 'X', type: 'ASSET', isPostable: true, parentId: p.id })).status).toBe(422);
      const h = await header('ASSET');
      expect((await createAccount({ code: testTag(), name: 'X', type: 'EXPENSE', isPostable: true, parentId: h.id })).status).toBe(422);
      const h2 = await header('ASSET');
      await http().patch(`/api/v1/accounts/${h2.id}`).set(auth(finance)).send({ parentId: h.id }).expect(200);
      await http().patch(`/api/v1/accounts/${h.id}`).set(auth(finance)).send({ parentId: h2.id }).expect(422);
      await http().patch(`/api/v1/accounts/${h.id}`).set(auth(finance)).send({ parentId: h.id }).expect(422);
    });

    it('header yang punya anak aktif tidak bisa dijadikan akun posting → 422', async () => {
      const h = await header();
      await postable(h.id);
      await http().patch(`/api/v1/accounts/${h.id}`).set(auth(finance)).send({ isPostable: true }).expect(422);
    });

    it('akun berjurnal: ganti tipe/saldo normal/non-posting → 422, ganti nama → 200', async () => {
      const a = await postable();
      await addJournalLine(a.id);
      await http().patch(`/api/v1/accounts/${a.id}`).set(auth(finance)).send({ type: 'EXPENSE' }).expect(422);
      await http().patch(`/api/v1/accounts/${a.id}`).set(auth(finance)).send({ normalBalance: 'CREDIT' }).expect(422);
      await http().patch(`/api/v1/accounts/${a.id}`).set(auth(finance)).send({ isPostable: false }).expect(422);
      const res = await http().patch(`/api/v1/accounts/${a.id}`).set(auth(finance)).send({ name: 'Nama Baru', type: 'ASSET' }).expect(200);
      expect(res.body.data).toMatchObject({ name: 'Nama Baru', hasJournals: true });
      await http().delete(`/api/v1/accounts/${a.id}`).set(auth(finance)).expect(409);
    });

    it('akun terpetakan tidak bisa dinonaktifkan / dihapus', async () => {
      const mapping = await prisma.accountMapping.findUniqueOrThrow({ where: { key: 'INVENTORY' } });
      await http().patch(`/api/v1/accounts/${mapping.accountId}`).set(auth(finance)).send({ isActive: false }).expect(422);
      await http().patch(`/api/v1/accounts/${mapping.accountId}`).set(auth(finance)).send({ isPostable: false }).expect(422);
      await http().delete(`/api/v1/accounts/${mapping.accountId}`).set(auth(finance)).expect(409);
    });

    it('akun yang punya anak tidak bisa dihapus; akun bebas bisa', async () => {
      const h = await header();
      const child = await postable(h.id);
      await http().delete(`/api/v1/accounts/${h.id}`).set(auth(finance)).expect(409);
      await http().delete(`/api/v1/accounts/${child.id}`).set(auth(finance)).expect(200);
      await http().delete(`/api/v1/accounts/${h.id}`).set(auth(finance)).expect(200);
      await http().delete(`/api/v1/accounts/${h.id}`).set(auth(finance)).expect(404);
    });

    it('SALES (tanpa finance.read/finance.coa): GET/POST/PATCH/DELETE 403', async () => {
      const a = await postable();
      await http().get('/api/v1/accounts').set(auth(sales)).expect(403);
      expect((await createAccount({ code: testTag(), name: 'X', type: 'ASSET', isPostable: true }, sales)).status).toBe(403);
      await http().patch(`/api/v1/accounts/${a.id}`).set(auth(sales)).send({ name: 'X' }).expect(403);
      await http().delete(`/api/v1/accounts/${a.id}`).set(auth(sales)).expect(403);
    });
  });

  describe('pemetaan', () => {
    it('GET mengembalikan 12 kunci beserta akunnya', async () => {
      const res = await http().get('/api/v1/account-mappings').set(auth(finance)).expect(200);
      await http().get('/api/v1/account-mappings').set(auth(sales)).expect(403);
      const items = res.body.data as { key: string; account: { code: string } | null }[];
      expect(items).toHaveLength(12);
      expect(items.find((m) => m.key === 'INVENTORY')?.account).not.toBeNull();
    });

    it('PATCH ke akun header/nonaktif → 422; key tak dikenal → 400; SALES → 403', async () => {
      const h = await header();
      await http().patch('/api/v1/account-mappings/INVENTORY').set(auth(finance)).send({ accountId: h.id }).expect(422);
      const inactive = await postable();
      await http().patch(`/api/v1/accounts/${inactive.id}`).set(auth(finance)).send({ isActive: false }).expect(200);
      await http().patch('/api/v1/account-mappings/INVENTORY').set(auth(finance)).send({ accountId: inactive.id }).expect(422);
      await http().patch('/api/v1/account-mappings/BOGUS').set(auth(finance)).send({ accountId: h.id }).expect(400);
      await http().patch('/api/v1/account-mappings/INVENTORY').set(auth(sales)).send({ accountId: h.id }).expect(403);
    });

    it('PATCH valid → 200 dan tercatat; dikembalikan ke akun semula', async () => {
      const original = await prisma.accountMapping.findUniqueOrThrow({ where: { key: 'ROUNDING' } });
      const target = await postable(undefined, 'EXPENSE');
      try {
        const res = await http().patch('/api/v1/account-mappings/ROUNDING').set(auth(finance)).send({ accountId: target.id }).expect(200);
        expect(res.body.data).toMatchObject({ key: 'ROUNDING', account: { id: target.id, code: target.code } });
        const audit = await prisma.auditLog.findFirst({ where: { entityType: 'AccountMapping', entityId: 'ROUNDING' }, orderBy: { createdAt: 'desc' } });
        expect(audit).not.toBeNull();
      } finally {
        await prisma.accountMapping.update({ where: { key: 'ROUNDING' }, data: { accountId: original.accountId } });
      }
    });
  });
});
