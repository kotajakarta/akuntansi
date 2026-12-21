import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';

describe('reporting & accounts', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let finance: Session;
  let sales: Session;
  const users: string[] = [];
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    finance = await sessionFor(app, prisma, ['FINANCE'], users);
    sales = await sessionFor(app, prisma, ['SALES'], users);
  });

  afterAll(async () => {
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  it('GET /accounts mengembalikan daftar akun COA ASSET postable untuk FINANCE; SALES → 403', async () => {
    const res = await http()
      .get('/api/v1/accounts?type=ASSET&isPostable=true&isActive=true')
      .set(auth(finance))
      .expect(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.data.some((a: { code: string }) => a.code === '1-1100')).toBe(true);

    await http().get('/api/v1/accounts').set(auth(sales)).expect(403);
  });

  it('GET /reporting/dashboard mengembalikan KPI dan tren 6 bulan', async () => {
    const res = await http().get('/api/v1/reporting/dashboard').set(auth(sales)).expect(200);
    const d = res.body.data;
    expect(typeof d.totalRevenue).toBe('string');
    expect(typeof d.grossProfit).toBe('string');
    expect(typeof d.inventoryValuation).toBe('string');
    expect(typeof d.pendingPoCount).toBe('number');
    expect(typeof d.pendingSoCount).toBe('number');
    expect(Array.isArray(d.monthlyTrend)).toBe(true);
    expect(d.monthlyTrend).toHaveLength(6);
    expect(Array.isArray(d.lowStockItems)).toBe(true);
  });

  it('GET /reporting/trial-balance seimbang (totalDebit === totalCredit) untuk FINANCE; SALES → 403', async () => {
    const res = await http().get('/api/v1/reporting/trial-balance').set(auth(finance)).expect(200);
    expect(res.body.data.totalDebit).toBe(res.body.data.totalCredit);
    expect(Array.isArray(res.body.data.rows)).toBe(true);

    await http().get('/api/v1/reporting/trial-balance').set(auth(sales)).expect(403);
  });

  it('endpoint ekspor CSV mengembalikan text/csv dengan header valid; RBAC coretax menolak SALES', async () => {
    const stockCsv = await http().get('/api/v1/reporting/exports/stock.csv').set(auth(sales)).expect(200);
    expect(stockCsv.headers['content-type']).toContain('text/csv');
    expect(stockCsv.text).toContain('SKU,Produk,Gudang');

    const salesCsv = await http().get('/api/v1/reporting/exports/sales.csv').set(auth(sales)).expect(200);
    expect(salesCsv.text).toContain('Nomor,Tanggal,Customer');

    const purchCsv = await http().get('/api/v1/reporting/exports/purchases.csv').set(auth(finance)).expect(200);
    expect(purchCsv.text).toContain('Nomor,Tanggal,Supplier');

    const coretax = await http().get('/api/v1/reporting/exports/coretax.csv').set(auth(finance)).expect(200);
    expect(coretax.text).toContain('NomorInvoice,Tanggal,NomorFakturPajak');

    await http().get('/api/v1/reporting/exports/coretax.csv').set(auth(sales)).expect(403);
  });
});
