import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { Prisma } from '../../src/generated/prisma/client';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { createTestProduct, softDeleteTagged, testTag, type TaggedIds } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';

describe('master sederhana: kategori, satuan, gudang', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let manager: Session;
  let sales: Session;
  const users: string[] = [];
  const tagged: Required<Pick<TaggedIds, 'categories' | 'uoms' | 'warehouses' | 'products'>> = {
    categories: [],
    uoms: [],
    warehouses: [],
    products: [],
  };
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const http = () => request(app.getHttpServer());

  const createCategory = async (body: Record<string, unknown>) => {
    const res = await http().post('/api/v1/categories').set(auth(manager)).send(body);
    if (res.status === 201) tagged.categories.push(res.body.data.id as string);
    return res;
  };

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    manager = await sessionFor(app, prisma, ['MANAGER'], users);
    sales = await sessionFor(app, prisma, ['SALES'], users);
  });

  afterAll(async () => {
    await softDeleteTagged(prisma, tagged);
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  it('SALES boleh GET /uoms, POST → 403', async () => {
    const list = await http().get('/api/v1/uoms').query({ search: 'PCS' }).set(auth(sales)).expect(200);
    expect((list.body.data as { code: string }[]).some((u) => u.code === 'PCS')).toBe(true);
    await http().post('/api/v1/uoms').set(auth(sales)).send({ code: 'XX', name: 'X' }).expect(403);
  });

  it('kategori: kode di-uppercase, duplikat aktif 409, setelah DELETE kode bisa dipakai lagi', async () => {
    const code = testTag();
    const res = await createCategory({ code: ` ${code.toLowerCase()} `, name: 'Minuman' });
    expect(res.status).toBe(201);
    expect(res.body.data.code).toBe(code);
    expect((await createCategory({ code, name: 'Lagi' })).status).toBe(409);
    await http().delete(`/api/v1/categories/${res.body.data.id}`).set(auth(manager)).expect(200);
    await http().get(`/api/v1/categories/${res.body.data.id}`).set(auth(manager)).expect(404);
    expect((await createCategory({ code, name: 'Baru' })).status).toBe(201);
  });

  it('kategori: parent = dirinya sendiri atau cucunya → 422', async () => {
    const root = (await createCategory({ code: testTag(), name: 'Root' })).body.data;
    const child = (await createCategory({ code: testTag(), name: 'Child', parentId: root.id })).body.data;
    const grand = (await createCategory({ code: testTag(), name: 'Grand', parentId: child.id })).body.data;
    await http().patch(`/api/v1/categories/${root.id}`).set(auth(manager)).send({ parentId: root.id }).expect(422);
    await http().patch(`/api/v1/categories/${root.id}`).set(auth(manager)).send({ parentId: grand.id }).expect(422);
    await http().delete(`/api/v1/categories/${root.id}`).set(auth(manager)).expect(409);
  });

  it('kategori dengan produk → DELETE 409', async () => {
    const cat = (await createCategory({ code: testTag(), name: 'Dipakai' })).body.data;
    const product = await createTestProduct(prisma);
    tagged.products.push(product.id);
    await prisma.product.update({ where: { id: product.id }, data: { categoryId: cat.id } });
    const res = await http().delete(`/api/v1/categories/${cat.id}`).set(auth(manager)).expect(409);
    expect(res.body.message).toBe('Kategori masih dipakai');
  });

  it('satuan: buat, duplikat 409, yang dipakai produk → DELETE 409', async () => {
    const code = `U${randomBytes(3).toString('hex').toUpperCase()}`;
    const res = await http().post('/api/v1/uoms').set(auth(manager)).send({ code, name: 'Satuan Test' }).expect(201);
    tagged.uoms.push(res.body.data.id as string);
    await http().post('/api/v1/uoms').set(auth(manager)).send({ code, name: 'Dobel' }).expect(409);
    await http().post('/api/v1/uoms').set(auth(manager)).send({ code: 'AB-1', name: 'X' }).expect(400);
    const product = await createTestProduct(prisma, { baseUomCode: code });
    tagged.products.push(product.id);
    const del = await http().delete(`/api/v1/uoms/${res.body.data.id}`).set(auth(manager)).expect(409);
    expect(del.body.message).toBe('Satuan masih dipakai');
  });

  it('gudang dengan stok → nonaktifkan/ubah tipe/hapus 409; tanpa stok boleh', async () => {
    const res = await http()
      .post('/api/v1/warehouses')
      .set(auth(manager))
      .send({ code: testTag(), name: 'Gudang Test', type: 'NORMAL', address: 'Jl. Test' })
      .expect(201);
    const id = res.body.data.id as string;
    tagged.warehouses.push(id);
    const product = await createTestProduct(prisma);
    tagged.products.push(product.id);
    // Fixture langsung ke tabel saldo: satu-satunya pengecualian aturan "lewat StockEngine".
    await prisma.stockBalance.create({ data: { productId: product.id, warehouseId: id, qtyOnHand: new Prisma.Decimal(5) } });
    const off = await http().patch(`/api/v1/warehouses/${id}`).set(auth(manager)).send({ isActive: false }).expect(409);
    expect(off.body.message).toBe('Gudang masih memiliki stok');
    await http().patch(`/api/v1/warehouses/${id}`).set(auth(manager)).send({ type: 'DAMAGED' }).expect(409);
    await http().delete(`/api/v1/warehouses/${id}`).set(auth(manager)).expect(409);
    await http().patch(`/api/v1/warehouses/${id}`).set(auth(manager)).send({ name: 'Ganti Nama' }).expect(200);

    const empty = await http()
      .post('/api/v1/warehouses')
      .set(auth(manager))
      .send({ code: testTag(), name: 'Gudang Kosong' })
      .expect(201);
    tagged.warehouses.push(empty.body.data.id as string);
    expect(empty.body.data.type).toBe('NORMAL');
    await http().patch(`/api/v1/warehouses/${empty.body.data.id}`).set(auth(manager)).send({ isActive: false }).expect(200);
    const list = await http().get('/api/v1/warehouses').query({ type: 'DAMAGED' }).set(auth(sales)).expect(200);
    expect((list.body.data as { type: string }[]).every((w) => w.type === 'DAMAGED')).toBe(true);
  });

  it('audit CREATE/UPDATE/DELETE tercatat dengan entityType Category', async () => {
    const cat = (await createCategory({ code: testTag(), name: 'Audit' })).body.data;
    await http().patch(`/api/v1/categories/${cat.id}`).set(auth(manager)).send({ name: 'Audit 2' }).expect(200);
    await http().delete(`/api/v1/categories/${cat.id}`).set(auth(manager)).expect(200);
    const logs = await prisma.auditLog.findMany({ where: { entityType: 'Category', entityId: cat.id }, orderBy: { createdAt: 'asc' } });
    expect(logs.map((l) => l.action)).toEqual(['CREATE', 'UPDATE', 'DELETE']);
    expect(logs.every((l) => l.actorId === manager.id)).toBe(true);
  });
});
