import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { Prisma } from '../../src/generated/prisma/client';
import { todayIn } from '../../src/common/validation/date-only';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { testTag } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';
import { createTestSupplier } from '../helpers/trade-fixtures';

describe('cash bank accounts', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let finance: Session;
  let sales: Session;
  let today: string;
  const users: string[] = [];
  const accounts: string[] = [];
  const cashBanks: string[] = [];
  const suppliers: string[] = [];
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    finance = await sessionFor(app, prisma, ['FINANCE'], users);
    sales = await sessionFor(app, prisma, ['SALES'], users);
    const setting = await prisma.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    today = todayIn(setting.timezone);
  });

  afterAll(async () => {
    const now = new Date();
    if (cashBanks.length > 0) await prisma.cashBankAccount.updateMany({ where: { id: { in: cashBanks } }, data: { deletedAt: now } });
    if (accounts.length > 0) await prisma.account.updateMany({ where: { id: { in: accounts } }, data: { deletedAt: now } });
    if (suppliers.length > 0) await prisma.supplier.updateMany({ where: { id: { in: suppliers } }, data: { deletedAt: now } });
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  it('buat kas/bank valid; akun sudah dipakai kas/bank aktif → 422; akun LIABILITY → 422; SALES POST → 403', async () => {
    const bankAcc = await prisma.account.findFirstOrThrow({ where: { code: '1-1200', deletedAt: null } });
    const liabAcc = await prisma.account.findFirstOrThrow({ where: { code: '2-1100', deletedAt: null } });
    const freshAsset = await prisma.account.create({
      data: { code: `1-${testTag().slice(-6)}`, name: 'Bank BCA Test', type: 'ASSET', normalBalance: 'DEBIT', isPostable: true },
    });
    accounts.push(freshAsset.id);

    // 1-1200 sudah dipakai BANK seed → 422
    await http()
      .post('/api/v1/cash-bank-accounts')
      .set(auth(finance))
      .send({ code: testTag(), name: 'Bank Duplikat', accountId: bankAcc.id })
      .expect(422);

    // Akun LIABILITY → 422
    await http()
      .post('/api/v1/cash-bank-accounts')
      .set(auth(finance))
      .send({ code: testTag(), name: 'Salah Tipe', accountId: liabAcc.id })
      .expect(422);

    // Akun ASSET postable bebas → 201
    const code = testTag().toLowerCase();
    const created = await http()
      .post('/api/v1/cash-bank-accounts')
      .set(auth(finance))
      .send({ code, name: 'Bank BCA', accountId: freshAsset.id, bankName: 'BCA', accountNumber: '1234567890' })
      .expect(201);
    cashBanks.push(created.body.data.id as string);
    expect(created.body.data.code).toBe(code.toUpperCase());

    // SALES POST → 403
    await http().post('/api/v1/cash-bank-accounts').set(auth(sales)).send({}).expect(403);
  });

  it('nonaktifkan atau hapus kas/bank yang dipakai payment DRAFT → 409', async () => {
    const freshAsset = await prisma.account.create({
      data: { code: `1-${testTag().slice(-6)}`, name: 'Bank Mandiri Test', type: 'ASSET', normalBalance: 'DEBIT', isPostable: true },
    });
    accounts.push(freshAsset.id);
    const cb = await http()
      .post('/api/v1/cash-bank-accounts')
      .set(auth(finance))
      .send({ code: testTag(), name: 'Bank Mandiri', accountId: freshAsset.id })
      .expect(201);
    const cbId = cb.body.data.id as string;
    cashBanks.push(cbId);

    const supplier = await createTestSupplier(prisma, { isPkp: false });
    suppliers.push(supplier.id);
    await prisma.payment.create({
      data: {
        number: `PAY-T-${testTag()}`,
        date: new Date(`${today}T00:00:00Z`),
        direction: 'OUT',
        cashBankAccountId: cbId,
        supplierId: supplier.id,
        amount: new Prisma.Decimal('1000'),
        status: 'DRAFT',
      },
    });

    await http().patch(`/api/v1/cash-bank-accounts/${cbId}`).set(auth(finance)).send({ isActive: false }).expect(409);
    await http().delete(`/api/v1/cash-bank-accounts/${cbId}`).set(auth(finance)).expect(409);
  });
});
