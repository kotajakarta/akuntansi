import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { Prisma } from '../../src/generated/prisma/client';
import { StockEngine } from '../../src/modules/inventory/engine/stock-engine.service';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { seedStock } from '../helpers/inventory-fixtures';
import { createTestProduct, createTestWarehouse, softDeleteTagged } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';

describe('API baca persediaan', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let engine: StockEngine;
  let sales: Session;
  const users: string[] = [];
  const products: string[] = [];
  const warehouses: string[] = [];
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const http = () => request(app.getHttpServer());

  const fixture = async (opts: { minStock?: string } = {}) => {
    const p = await createTestProduct(prisma, { minStock: opts.minStock });
    const w = await createTestWarehouse(prisma);
    products.push(p.id);
    warehouses.push(w.id);
    return { p, w };
  };

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    engine = app.get(StockEngine);
    sales = await sessionFor(app, prisma, ['SALES'], users);
  });

  afterAll(async () => {
    await softDeleteTagged(prisma, { products, warehouses });
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  it('saldo menampilkan qtyAvailable = onHand − reserved', async () => {
    const { p, w } = await fixture();
    await seedStock(engine, prisma, p.id, w.id, '10', '1000');
    await prisma.$transaction((tx) =>
      engine.apply(tx, { refType: 'SALES_ORDER', refId: randomUUID(), refNumber: 'SO-TEST', date: new Date() }, [
        { kind: 'RESERVE', productId: p.id, warehouseId: w.id, qty: new Prisma.Decimal(3) },
      ]),
    );
    const res = await http().get('/api/v1/inventory/balances').query({ warehouseId: w.id }).set(auth(sales)).expect(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      productId: p.id,
      warehouseId: w.id,
      qtyOnHand: '10',
      qtyReserved: '3',
      qtyAvailable: '7',
      product: { sku: p.sku, baseUom: { code: 'PCS' } },
      warehouse: { code: w.code },
    });
    const bySearch = await http().get('/api/v1/inventory/balances').query({ search: p.sku }).set(auth(sales)).expect(200);
    expect(bySearch.body.meta.total).toBe(1);
  });

  it('nonZero=true menyembunyikan saldo nol', async () => {
    const { p, w } = await fixture();
    await seedStock(engine, prisma, p.id, w.id, '2', '10');
    await prisma.$transaction((tx) =>
      engine.apply(tx, { refType: 'DELIVERY_ORDER', refId: randomUUID(), refNumber: 'DO-TEST', date: new Date() }, [
        { kind: 'OUT', productId: p.id, warehouseId: w.id, qty: new Prisma.Decimal(2) },
      ]),
    );
    const all = await http().get('/api/v1/inventory/balances').query({ productId: p.id }).set(auth(sales)).expect(200);
    expect(all.body.data).toHaveLength(1);
    const nonZero = await http().get('/api/v1/inventory/balances').query({ productId: p.id, nonZero: 'true' }).set(auth(sales)).expect(200);
    expect(nonZero.body.data).toHaveLength(0);
  });

  it('kartu stok produk berisi movement urut waktu dengan refNumber', async () => {
    const { p, w } = await fixture();
    await seedStock(engine, prisma, p.id, w.id, '5', '100');
    await prisma.$transaction((tx) =>
      engine.apply(tx, { refType: 'DELIVERY_ORDER', refId: randomUUID(), refNumber: 'DO-KARTU', date: new Date() }, [
        { kind: 'OUT', productId: p.id, warehouseId: w.id, qty: new Prisma.Decimal(2) },
      ]),
    );
    const res = await http().get('/api/v1/inventory/movements').query({ productId: p.id }).set(auth(sales)).expect(200);
    const rows = res.body.data as { type: string; refNumber: string; qtyOnHandAfter: string; warehouse: { code: string } }[];
    expect(rows.map((r) => [r.type, r.refNumber, r.qtyOnHandAfter])).toEqual([
      ['IN', 'TEST-OPENING', '5'],
      ['OUT', 'DO-KARTU', '3'],
    ]);
    expect(rows[0]?.warehouse.code).toBe(w.code);
    const desc = await http().get('/api/v1/inventory/movements').query({ productId: p.id, sortOrder: 'desc' }).set(auth(sales)).expect(200);
    expect((desc.body.data as { refNumber: string }[])[0]?.refNumber).toBe('DO-KARTU');
  });

  it('productId wajib di /inventory/movements → 400', async () => {
    await http().get('/api/v1/inventory/movements').set(auth(sales)).expect(400);
  });

  it('low stock: minStock 5, available 4 → muncul; stok di gudang DAMAGED tidak dihitung', async () => {
    const { p, w } = await fixture({ minStock: '5' });
    const damaged = await createTestWarehouse(prisma, { type: 'DAMAGED' });
    warehouses.push(damaged.id);
    await seedStock(engine, prisma, p.id, w.id, '4', '100');
    await seedStock(engine, prisma, p.id, damaged.id, '10', '100');
    const res = await http().get('/api/v1/inventory/low-stock').query({ search: p.sku }).set(auth(sales)).expect(200);
    expect(res.body.data).toEqual([{ productId: p.id, sku: p.sku, name: p.name, minStock: '5', qtyAvailable: '4' }]);

    const healthy = await fixture({ minStock: '5' });
    await seedStock(engine, prisma, healthy.p.id, healthy.w.id, '6', '100');
    const none = await http().get('/api/v1/inventory/low-stock').query({ search: healthy.p.sku }).set(auth(sales)).expect(200);
    expect(none.body.data).toEqual([]);

    const empty = await fixture({ minStock: '1' });
    const zero = await http().get('/api/v1/inventory/low-stock').query({ search: empty.p.sku }).set(auth(sales)).expect(200);
    expect(zero.body.data).toEqual([{ productId: empty.p.id, sku: empty.p.sku, name: empty.p.name, minStock: '1', qtyAvailable: '0' }]);
  });

  it('tanpa login → 401', async () => {
    await http().get('/api/v1/inventory/balances').expect(401);
  });
});
