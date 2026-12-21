import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { softDeleteTagged, testTag, type TaggedIds } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';

describe('kategori partner', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let manager: Session;
  let sales: Session;
  const users: string[] = [];
  const tagged: Required<Pick<TaggedIds, 'partnerCategories' | 'customers'>> = { partnerCategories: [], customers: [] };
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const http = () => request(app.getHttpServer());

  const createPc = async (body: Record<string, unknown>) => {
    const res = await http().post('/api/v1/partner-categories').set(auth(manager)).send(body);
    if (res.status === 201) tagged.partnerCategories.push(res.body.data.id as string);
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

  it('MANAGER membuat kategori CUSTOMER & SUPPLIER berkode sama → 201; duplikat tipe sama → 409', async () => {
    const code = testTag();
    const c = await createPc({ type: 'CUSTOMER', code: code.toLowerCase(), name: 'Retail', description: 'Toko eceran' });
    expect(c.status).toBe(201);
    expect(c.body.data).toMatchObject({ type: 'CUSTOMER', code, name: 'Retail', description: 'Toko eceran', isActive: true });
    expect((await createPc({ type: 'SUPPLIER', code, name: 'Retail' })).status).toBe(201);
    expect((await createPc({ type: 'CUSTOMER', code, name: 'Lagi' })).status).toBe(409);
    expect((await createPc({ type: 'LAINNYA', code: testTag(), name: 'X' })).status).toBe(400);
  });

  it('list ?type hanya mengembalikan tipe itu; ?search cocok code/name', async () => {
    const code = testTag();
    await createPc({ type: 'CUSTOMER', code, name: 'Distributor Besar' });
    await createPc({ type: 'SUPPLIER', code, name: 'Distributor Besar' });
    const res = await http().get('/api/v1/partner-categories').query({ type: 'CUSTOMER', search: code }).set(auth(manager)).expect(200);
    const items = res.body.data as { type: string; code: string }[];
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ type: 'CUSTOMER', code });
  });

  it('PATCH dengan type → 400; PATCH name/isActive → 200', async () => {
    const created = await createPc({ type: 'CUSTOMER', code: testTag(), name: 'Awal' });
    const id = created.body.data.id as string;
    await http().patch(`/api/v1/partner-categories/${id}`).set(auth(manager)).send({ type: 'SUPPLIER' }).expect(400);
    const res = await http().patch(`/api/v1/partner-categories/${id}`).set(auth(manager)).send({ name: 'Ubah', isActive: false }).expect(200);
    expect(res.body.data).toMatchObject({ type: 'CUSTOMER', name: 'Ubah', isActive: false });
  });

  it('SALES: GET 200, POST 403', async () => {
    await http().get('/api/v1/partner-categories').set(auth(sales)).expect(200);
    await http().post('/api/v1/partner-categories').set(auth(sales)).send({ type: 'CUSTOMER', code: testTag(), name: 'X' }).expect(403);
  });

  it('DELETE kategori yang dipakai customer aktif → 409; setelah customer dihapus → 200', async () => {
    const created = await createPc({ type: 'CUSTOMER', code: testTag(), name: 'Dipakai' });
    const id = created.body.data.id as string;
    const customer = await prisma.customer.create({ data: { code: testTag(), name: 'Toko Uji', partnerCategoryId: id } });
    tagged.customers.push(customer.id);
    await http().delete(`/api/v1/partner-categories/${id}`).set(auth(manager)).expect(409);
    await prisma.customer.update({ where: { id: customer.id }, data: { deletedAt: new Date() } });
    await http().delete(`/api/v1/partner-categories/${id}`).set(auth(manager)).expect(200);
    await http().get(`/api/v1/partner-categories/${id}`).set(auth(manager)).expect(404);
  });
});
