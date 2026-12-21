import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { Prisma } from '../../src/generated/prisma/client';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { createTestWarehouse, softDeleteTagged, testTag } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';

type UomRow = { uom: { code: string }; uomId: string; conversionFactor: string; isDefaultPurchase: boolean; isDefaultSales: boolean };

describe('produk multi-satuan', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let purchasing: Session;
  let sales: Session;
  const users: string[] = [];
  const products: string[] = [];
  const priceLists: string[] = [];
  const warehouses: string[] = [];
  const uomIds: Record<string, string> = {};
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const http = () => request(app.getHttpServer());

  const createProduct = async (extra: Record<string, unknown> = {}) => {
    const res = await http()
      .post('/api/v1/products')
      .set(auth(purchasing))
      .send({ sku: testTag(), name: 'Teh Botol', baseUomId: uomIds.PCS, sellPrice: '1500', ...extra });
    if (res.status === 201) products.push(res.body.data.id as string);
    return res;
  };

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    purchasing = await sessionFor(app, prisma, ['PURCHASING'], users);
    sales = await sessionFor(app, prisma, ['SALES'], users);
    for (const u of await prisma.uom.findMany({ where: { code: { in: ['PCS', 'DUS', 'PAK', 'LUSIN'] }, deletedAt: null } })) {
      uomIds[u.code] = u.id;
    }
  });

  afterAll(async () => {
    await softDeleteTagged(prisma, { products, priceLists, warehouses });
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  it('PURCHASING membuat produk dengan DUS=24; uoms PCS "1" dan DUS "24"; avgCost "0"', async () => {
    const res = await createProduct({ uoms: [{ uomId: uomIds.DUS, conversionFactor: '24', isDefaultPurchase: true }] });
    expect(res.status).toBe(201);
    const data = res.body.data;
    expect(data.avgCost).toBe('0');
    expect(data.sellPrice).toBe('1500');
    expect(data.baseUom.code).toBe('PCS');
    const uoms = data.uoms as UomRow[];
    const byCode = Object.fromEntries(uoms.map((u) => [u.uom.code, u]));
    expect(byCode.PCS?.conversionFactor).toBe('1');
    expect(byCode.DUS?.conversionFactor).toBe('24');
    expect(byCode.DUS?.isDefaultPurchase).toBe(true);
    expect(byCode.PCS?.isDefaultPurchase).toBe(false);
    expect(byCode.PCS?.isDefaultSales).toBe(true);
    const audit = await prisma.auditLog.count({ where: { entityType: 'Product', entityId: data.id, action: 'CREATE' } });
    expect(audit).toBe(1);
  });

  it('SALES POST /products → 403, GET → 200', async () => {
    await http().post('/api/v1/products').set(auth(sales)).send({ sku: testTag(), name: 'x', baseUomId: uomIds.PCS }).expect(403);
    await http().get('/api/v1/products').set(auth(sales)).expect(200);
  });

  it('avgCost di body → 400; baseUomId di PATCH → 400; conversionFactor di PATCH uom → 400', async () => {
    expect((await createProduct({ avgCost: '100' })).status).toBe(400);
    const p = (await createProduct({ uoms: [{ uomId: uomIds.DUS, conversionFactor: '12' }] })).body.data;
    await http().patch(`/api/v1/products/${p.id}`).set(auth(purchasing)).send({ baseUomId: uomIds.DUS }).expect(400);
    await http()
      .patch(`/api/v1/products/${p.id}/uoms/${uomIds.DUS}`)
      .set(auth(purchasing))
      .send({ conversionFactor: '10' })
      .expect(400);
    const ok = await http()
      .patch(`/api/v1/products/${p.id}/uoms/${uomIds.DUS}`)
      .set(auth(purchasing))
      .send({ isDefaultSales: true })
      .expect(200);
    const rows = ok.body.data.uoms as UomRow[];
    expect(rows.filter((u) => u.isDefaultSales).map((u) => u.uom.code)).toEqual(['DUS']);
  });

  it('satuan alternatif sama dengan satuan dasar atau duplikat → 422; dua default pembelian → 422', async () => {
    expect((await createProduct({ uoms: [{ uomId: uomIds.PCS, conversionFactor: '2' }] })).status).toBe(422);
    expect(
      (
        await createProduct({
          uoms: [
            { uomId: uomIds.DUS, conversionFactor: '24' },
            { uomId: uomIds.DUS, conversionFactor: '12' },
          ],
        })
      ).status,
    ).toBe(422);
    expect(
      (
        await createProduct({
          uoms: [
            { uomId: uomIds.DUS, conversionFactor: '24', isDefaultPurchase: true },
            { uomId: uomIds.PAK, conversionFactor: '6', isDefaultPurchase: true },
          ],
        })
      ).status,
    ).toBe(422);
  });

  it('SKU duplikat → 409; barcode bentrok dengan barcode ProductUom produk lain → 409', async () => {
    const sku = testTag();
    expect((await createProduct({ sku })).status).toBe(201);
    expect((await createProduct({ sku })).status).toBe(409);
    const barcode = `899${Date.now()}`;
    expect((await createProduct({ uoms: [{ uomId: uomIds.DUS, conversionFactor: '24', barcode }] })).status).toBe(201);
    const clash = await createProduct({ barcode });
    expect(clash.status).toBe(409);
    expect(clash.body.message).toBe('Barcode sudah dipakai');
  });

  it('by-barcode untuk barcode DUS mengembalikan uom DUS faktor "24"; search menemukan lewat barcode satuan', async () => {
    const barcode = `898${Date.now()}`;
    const p = (await createProduct({ uoms: [{ uomId: uomIds.DUS, conversionFactor: '24', barcode }] })).body.data;
    const res = await http().get(`/api/v1/products/by-barcode/${barcode}`).set(auth(sales)).expect(200);
    expect(res.body.data.product.id).toBe(p.id);
    expect(res.body.data.uom.code).toBe('DUS');
    expect(res.body.data.conversionFactor).toBe('24');
    await http().get('/api/v1/products/by-barcode/tidak-ada-123').set(auth(sales)).expect(404);
    const list = await http().get('/api/v1/products').query({ search: barcode }).set(auth(sales)).expect(200);
    expect((list.body.data as { id: string }[]).map((x) => x.id)).toEqual([p.id]);
  });

  it('hapus satuan dasar → 409; satuan dipakai di price_list_items → 409; satuan tak terpakai → 200', async () => {
    const p = (
      await createProduct({
        uoms: [
          { uomId: uomIds.DUS, conversionFactor: '24' },
          { uomId: uomIds.LUSIN, conversionFactor: '12' },
        ],
      })
    ).body.data;
    const base = await http().delete(`/api/v1/products/${p.id}/uoms/${uomIds.PCS}`).set(auth(purchasing)).expect(409);
    expect(base.body.message).toBe('Satuan dasar tidak bisa dihapus');

    const list = await prisma.priceList.create({ data: { code: testTag(), name: 'PL Test' } });
    priceLists.push(list.id);
    await prisma.priceListItem.create({
      data: { priceListId: list.id, productId: p.id, uomId: uomIds.DUS as string, price: new Prisma.Decimal(30000) },
    });
    const used = await http().delete(`/api/v1/products/${p.id}/uoms/${uomIds.DUS}`).set(auth(purchasing)).expect(409);
    expect(used.body.message).toBe('Satuan sudah dipakai di transaksi atau daftar harga');

    const ok = await http().delete(`/api/v1/products/${p.id}/uoms/${uomIds.LUSIN}`).set(auth(purchasing)).expect(200);
    expect((ok.body.data.uoms as UomRow[]).map((u) => u.uom.code).sort()).toEqual(['DUS', 'PCS']);

    const added = await http()
      .post(`/api/v1/products/${p.id}/uoms`)
      .set(auth(purchasing))
      .send({ uomId: uomIds.PAK, conversionFactor: '6' })
      .expect(201);
    expect((added.body.data.uoms as UomRow[]).map((u) => u.uom.code).sort()).toEqual(['DUS', 'PAK', 'PCS']);
    await http()
      .post(`/api/v1/products/${p.id}/uoms`)
      .set(auth(purchasing))
      .send({ uomId: uomIds.PAK, conversionFactor: '8' })
      .expect(422);
  });

  it('produk dengan stok → DELETE 409; tanpa stok → soft delete', async () => {
    const p = (await createProduct()).body.data;
    const wh = await createTestWarehouse(prisma);
    warehouses.push(wh.id);
    await prisma.stockBalance.create({ data: { productId: p.id, warehouseId: wh.id, qtyOnHand: new Prisma.Decimal(3) } });
    const res = await http().delete(`/api/v1/products/${p.id}`).set(auth(purchasing)).expect(409);
    expect(res.body.message).toBe('Produk masih memiliki stok');
    const q = (await createProduct()).body.data;
    await http().delete(`/api/v1/products/${q.id}`).set(auth(purchasing)).expect(200);
    await http().get(`/api/v1/products/${q.id}`).set(auth(purchasing)).expect(404);
  });

  it('sellPrice "12.34567" → 400; PATCH sellPrice/minStock tersimpan sebagai string desimal', async () => {
    expect((await createProduct({ sellPrice: '12.34567' })).status).toBe(400);
    const p = (await createProduct()).body.data;
    const res = await http()
      .patch(`/api/v1/products/${p.id}`)
      .set(auth(purchasing))
      .send({ sellPrice: '2500.5', minStock: '10' })
      .expect(200);
    expect(res.body.data.sellPrice).toBe('2500.5');
    expect(res.body.data.minStock).toBe('10');
  });
});
