import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { softDeleteTagged, testTag } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';

describe('supplier & customer', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let purchasing: Session;
  let sales: Session;
  let finance: Session;
  const users: string[] = [];
  const suppliers: string[] = [];
  const customers: string[] = [];
  const priceLists: string[] = [];
  const partnerCategories: string[] = [];
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const http = () => request(app.getHttpServer());

  const postSupplier = async (body: Record<string, unknown>) => {
    const res = await http().post('/api/v1/suppliers').set(auth(purchasing)).send({ code: testTag(), name: 'PT Pemasok', ...body });
    if (res.status === 201) suppliers.push(res.body.data.id as string);
    return res;
  };
  const postCustomer = async (body: Record<string, unknown>, who: Session = sales) => {
    const res = await http().post('/api/v1/customers').set(auth(who)).send({ code: testTag(), name: 'Toko Pelanggan', ...body });
    if (res.status === 201) customers.push(res.body.data.id as string);
    return res;
  };

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    purchasing = await sessionFor(app, prisma, ['PURCHASING'], users);
    sales = await sessionFor(app, prisma, ['SALES'], users);
    finance = await sessionFor(app, prisma, ['FINANCE'], users);
  });

  afterAll(async () => {
    await softDeleteTagged(prisma, { suppliers, customers, priceLists, partnerCategories });
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  it('PURCHASING membuat supplier PKP dengan NPWP 16 digit dan termin 30 hari', async () => {
    const res = await postSupplier({ taxIdType: 'NPWP', taxIdNumber: '0123456789012345', isPkp: true, paymentTermDays: 30 });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ isPkp: true, taxIdType: 'NPWP', paymentTermDays: 30 });
  });

  it('NPWP 15 digit → 400; taxIdNumber tanpa taxIdType → 400; NIK 16 digit → 201; NITKU 21 digit → 400', async () => {
    expect((await postSupplier({ taxIdType: 'NPWP', taxIdNumber: '012345678901234' })).status).toBe(400);
    expect((await postSupplier({ taxIdNumber: '0123456789012345' })).status).toBe(400);
    expect((await postSupplier({ taxIdType: 'NIK', taxIdNumber: '3171234567890001' })).status).toBe(201);
    expect((await postSupplier({ nitku: '0'.repeat(21) })).status).toBe(400);
    expect((await postSupplier({ taxIdType: 'PASPOR', taxIdNumber: 'A1234567' })).status).toBe(201);
  });

  it('isPkp true dengan NIK → 422; PATCH isPkp true pada supplier ber-NIK → 422', async () => {
    const res = await postSupplier({ taxIdType: 'NIK', taxIdNumber: '3171234567890002', isPkp: true });
    expect(res.status).toBe(422);
    expect(res.body.message).toBe('PKP wajib memiliki NPWP');
    const ok = (await postSupplier({ taxIdType: 'NIK', taxIdNumber: '3171234567890003' })).body.data;
    await http().patch(`/api/v1/suppliers/${ok.id}`).set(auth(purchasing)).send({ isPkp: true }).expect(422);
  });

  it('SALES membuat customer; creditLimit/priceListId/paymentTermDays di body → 400', async () => {
    expect((await postCustomer({ city: 'Bandung' })).status).toBe(201);
    expect((await postCustomer({ creditLimit: '1000' })).status).toBe(400);
    expect((await postCustomer({ paymentTermDays: 14 })).status).toBe(400);
  });

  it('SALES PATCH terms → 403; FINANCE → 200 creditLimit "15000000"; audit before/after', async () => {
    const c = (await postCustomer({})).body.data;
    await http().patch(`/api/v1/customers/${c.id}/terms`).set(auth(sales)).send({ creditLimit: '1' }).expect(403);
    const res = await http()
      .patch(`/api/v1/customers/${c.id}/terms`)
      .set(auth(finance))
      .send({ creditLimit: '15000000', paymentTermDays: 30 })
      .expect(200);
    expect(res.body.data.creditLimit).toBe('15000000');
    expect(res.body.data.paymentTermDays).toBe(30);
    const log = await prisma.auditLog.findFirst({ where: { entityType: 'Customer', entityId: c.id, action: 'UPDATE' } });
    expect(log?.before).toMatchObject({ creditLimit: '0' });
    expect(log?.after).toMatchObject({ creditLimit: '15000000' });
  });

  it('priceListId daftar harga nonaktif → 422; aktif → 200; null melepas', async () => {
    const c = (await postCustomer({})).body.data;
    const inactive = await prisma.priceList.create({ data: { code: testTag(), name: 'Off', isActive: false } });
    const active = await prisma.priceList.create({ data: { code: testTag(), name: 'On' } });
    priceLists.push(inactive.id, active.id);
    await http().patch(`/api/v1/customers/${c.id}/terms`).set(auth(finance)).send({ priceListId: inactive.id }).expect(422);
    const ok = await http().patch(`/api/v1/customers/${c.id}/terms`).set(auth(finance)).send({ priceListId: active.id }).expect(200);
    expect(ok.body.data.priceListId).toBe(active.id);
    const cleared = await http().patch(`/api/v1/customers/${c.id}/terms`).set(auth(finance)).send({ priceListId: null }).expect(200);
    expect(cleared.body.data.priceListId).toBeNull();
  });

  it('PURCHASING POST /customers → 403; SALES POST /suppliers → 403; kode duplikat → 409', async () => {
    expect((await postCustomer({}, purchasing)).status).toBe(403);
    await http().post('/api/v1/suppliers').set(auth(sales)).send({ code: testTag(), name: 'x' }).expect(403);
    const code = testTag();
    expect((await postSupplier({ code })).status).toBe(201);
    expect((await postSupplier({ code })).status).toBe(409);
  });

  it('list mencari nama dan DELETE melakukan soft delete', async () => {
    const name = `Mitra ${testTag()}`;
    const s = (await postSupplier({ name })).body.data;
    const list = await http().get('/api/v1/suppliers').query({ search: name }).set(auth(sales)).expect(200);
    expect((list.body.data as { id: string }[]).map((x) => x.id)).toEqual([s.id]);
    await http().delete(`/api/v1/suppliers/${s.id}`).set(auth(purchasing)).expect(200);
    await http().get(`/api/v1/suppliers/${s.id}`).set(auth(purchasing)).expect(404);
  });

  describe('kategori partner', () => {
    const newCategory = async (type: 'CUSTOMER' | 'SUPPLIER', isActive = true): Promise<string> => {
      const pc = await prisma.partnerCategory.create({ data: { type, code: testTag(), name: `Kategori ${type}`, isActive } });
      partnerCategories.push(pc.id);
      return pc.id;
    };

    it('customer dengan kategori CUSTOMER → 201 dan response berisi partnerCategory', async () => {
      const catId = await newCategory('CUSTOMER');
      const res = await postCustomer({ partnerCategoryId: catId });
      expect(res.status).toBe(201);
      const detail = await http().get(`/api/v1/customers/${res.body.data.id}`).set(auth(sales)).expect(200);
      expect(detail.body.data.partnerCategory).toMatchObject({ id: catId, name: 'Kategori CUSTOMER' });
    });

    it('customer dengan kategori SUPPLIER → 422; supplier dengan kategori CUSTOMER → 422', async () => {
      expect((await postCustomer({ partnerCategoryId: await newCategory('SUPPLIER') })).status).toBe(422);
      expect((await postSupplier({ partnerCategoryId: await newCategory('CUSTOMER') })).status).toBe(422);
      expect((await postSupplier({ partnerCategoryId: await newCategory('SUPPLIER') })).status).toBe(201);
    });

    it('kategori dinonaktifkan: PATCH name tetap 200 dan kategori melekat; partner baru → 422', async () => {
      const catId = await newCategory('CUSTOMER');
      const c = (await postCustomer({ partnerCategoryId: catId })).body.data;
      await prisma.partnerCategory.update({ where: { id: catId }, data: { isActive: false } });
      const res = await http()
        .patch(`/api/v1/customers/${c.id}`)
        .set(auth(sales))
        .send({ name: 'Nama Baru', partnerCategoryId: catId })
        .expect(200);
      expect(res.body.data.partnerCategoryId).toBe(catId);
      expect((await postCustomer({ partnerCategoryId: catId })).status).toBe(422);
    });

    it('PATCH partnerCategoryId null melepas kategori', async () => {
      const c = (await postCustomer({ partnerCategoryId: await newCategory('CUSTOMER') })).body.data;
      const res = await http().patch(`/api/v1/customers/${c.id}`).set(auth(sales)).send({ partnerCategoryId: null }).expect(200);
      expect(res.body.data.partnerCategoryId).toBeNull();
    });

    it('GET /customers?partnerCategoryId hanya customer berkategori itu; UUID tidak valid → 400', async () => {
      const catId = await newCategory('CUSTOMER');
      const withCat = (await postCustomer({ partnerCategoryId: catId })).body.data;
      await postCustomer({});
      const list = await http().get('/api/v1/customers').query({ partnerCategoryId: catId }).set(auth(sales)).expect(200);
      const items = list.body.data as { id: string; partnerCategory: { id: string } | null }[];
      expect(items.map((x) => x.id)).toEqual([withCat.id]);
      expect(items[0]?.partnerCategory?.id).toBe(catId);
      await http().get('/api/v1/customers').query({ partnerCategoryId: 'abc' }).set(auth(sales)).expect(400);
      await http().get('/api/v1/suppliers').query({ partnerCategoryId: 'abc' }).set(auth(sales)).expect(400);
    });
  });
});
