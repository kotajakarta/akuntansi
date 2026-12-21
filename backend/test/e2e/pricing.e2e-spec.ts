import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { createTestProduct, softDeleteTagged, testTag } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';

describe('daftar harga & resolusi harga', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let manager: Session;
  let sales: Session;
  const users: string[] = [];
  const products: string[] = [];
  const priceLists: string[] = [];
  const customers: string[] = [];
  let productId: string;
  let otherProductId: string;
  const uomIds: Record<string, string> = {};
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const http = () => request(app.getHttpServer());

  const createList = async (body: Record<string, unknown> = {}) => {
    const res = await http().post('/api/v1/price-lists').set(auth(manager)).send({ code: testTag(), name: 'Grosir Uji', ...body });
    if (res.status === 201) priceLists.push(res.body.data.id as string);
    return res;
  };
  const customerWith = async (priceListId: string | null) => {
    const c = await prisma.customer.create({ data: { code: testTag(), name: 'Toko Uji', priceListId } });
    customers.push(c.id);
    return c.id;
  };
  const resolve = (query: Record<string, string>) =>
    http().get('/api/v1/pricing/resolve').query(query).set(auth(sales));

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    manager = await sessionFor(app, prisma, ['MANAGER'], users);
    sales = await sessionFor(app, prisma, ['SALES'], users);
    for (const u of await prisma.uom.findMany({ where: { code: { in: ['PCS', 'DUS', 'KG'] }, deletedAt: null } })) {
      uomIds[u.code] = u.id;
    }
    const p = await createTestProduct(prisma, { sellPrice: '1500', altUoms: [{ code: 'DUS', factor: '24' }] });
    const q = await createTestProduct(prisma);
    productId = p.id;
    otherProductId = q.id;
    products.push(p.id, q.id);
  });

  afterAll(async () => {
    await softDeleteTagged(prisma, { customers, priceLists, products });
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  it('tanpa customer → BASE_PRICE = sellPrice × faktor (1500 × 24 = 36000)', async () => {
    const res = await resolve({ productId, uomId: uomIds.DUS as string, qty: '1' }).expect(200);
    expect(res.body.data).toEqual({ unitPrice: '36000', source: 'BASE_PRICE', priceListId: null, conversionFactor: '24' });
  });

  it('customer dengan daftar harga, item DUS minQty 5 harga 33000: qty 5 → PRICE_LIST, qty 4 → BASE_PRICE', async () => {
    const list = (await createList()).body.data;
    const item = await http()
      .post(`/api/v1/price-lists/${list.id}/items`)
      .set(auth(manager))
      .send({ productId, uomId: uomIds.DUS, minQty: '5', price: '33000' })
      .expect(201);
    expect(item.body.data.price).toBe('33000');
    // upsert pada kunci yang sama memperbarui harga
    await http()
      .post(`/api/v1/price-lists/${list.id}/items`)
      .set(auth(manager))
      .send({ productId, uomId: uomIds.DUS, minQty: '5', price: '33000' })
      .expect(201);
    const items = await http().get(`/api/v1/price-lists/${list.id}/items`).set(auth(sales)).expect(200);
    expect(items.body.meta.total).toBe(1);
    expect(items.body.data[0].product.sku).toBeDefined();

    const customerId = await customerWith(list.id);
    const hit = await resolve({ customerId, productId, uomId: uomIds.DUS as string, qty: '5' }).expect(200);
    expect(hit.body.data).toMatchObject({ unitPrice: '33000', source: 'PRICE_LIST', priceListId: list.id });
    const miss = await resolve({ customerId, productId, uomId: uomIds.DUS as string, qty: '4' }).expect(200);
    expect(miss.body.data).toMatchObject({ unitPrice: '36000', source: 'BASE_PRICE', priceListId: null });
  });

  it('daftar harga kedaluwarsa (validTo kemarin) → BASE_PRICE', async () => {
    const list = (await createList({ validFrom: '2020-01-01', validTo: '2020-12-31' })).body.data;
    await http()
      .post(`/api/v1/price-lists/${list.id}/items`)
      .set(auth(manager))
      .send({ productId, uomId: uomIds.PCS, price: '1000' })
      .expect(201);
    const customerId = await customerWith(list.id);
    const res = await resolve({ customerId, productId, uomId: uomIds.PCS as string, qty: '1' }).expect(200);
    expect(res.body.data.source).toBe('BASE_PRICE');
    const past = await resolve({ customerId, productId, uomId: uomIds.PCS as string, qty: '1', date: '2020-06-01' }).expect(200);
    expect(past.body.data).toMatchObject({ source: 'PRICE_LIST', unitPrice: '1000' });
  });

  it('item dengan satuan yang bukan milik produk → 422; validTo < validFrom → 422', async () => {
    const list = (await createList()).body.data;
    await http()
      .post(`/api/v1/price-lists/${list.id}/items`)
      .set(auth(manager))
      .send({ productId: otherProductId, uomId: uomIds.DUS, price: '1' })
      .expect(422);
    expect((await createList({ validFrom: '2026-02-01', validTo: '2026-01-01' })).status).toBe(422);
  });

  it('daftar harga yang dipakai customer → DELETE 409; item bisa dihapus', async () => {
    const list = (await createList()).body.data;
    const item = await http()
      .post(`/api/v1/price-lists/${list.id}/items`)
      .set(auth(manager))
      .send({ productId, uomId: uomIds.PCS, price: '1400' })
      .expect(201);
    await customerWith(list.id);
    await http().delete(`/api/v1/price-lists/${list.id}`).set(auth(manager)).expect(409);
    await http().delete(`/api/v1/price-lists/${list.id}/items/${item.body.data.id}`).set(auth(manager)).expect(200);
  });

  it('SALES POST /price-lists → 403; resolve qty 0 → 400', async () => {
    await http().post('/api/v1/price-lists').set(auth(sales)).send({ code: testTag(), name: 'x' }).expect(403);
    await resolve({ productId, uomId: uomIds.PCS as string, qty: '0' }).expect(400);
  });
});
