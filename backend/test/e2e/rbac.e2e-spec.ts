import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import type { Role } from '../../src/generated/prisma/enums';
import { createE2eApp } from '../helpers/e2e-app';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { RbacProbeController } from '../helpers/rbac-probe.controller';
import { createTestUser, deleteTestUsers } from '../helpers/test-users';

describe('RBAC default-deny', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  const created: string[] = [];

  async function tokenFor(roles: Role[]): Promise<{ id: string; token: string }> {
    const user = await createTestUser(prisma, { roles });
    created.push(user.id);
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: user.username, password: user.password })
      .expect(200);
    return { id: user.id, token: res.body.data.accessToken as string };
  }

  const get = (path: string, token: string): request.Test =>
    request(app.getHttpServer()).get(`/api/v1/probe/${path}`).set('Authorization', `Bearer ${token}`);

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp({ extraControllers: [RbacProbeController] });
  });

  afterAll(async () => {
    await app.close();
    await deleteTestUsers(prisma, created);
    await prisma.$disconnect();
  });

  it('route tanpa dekorator permission → 403 walau sudah login', async () => {
    const { token } = await tokenFor(['SUPER_ADMIN']);
    const res = await get('open', token).expect(403);
    expect(res.body.message).toBe('Akses ditolak');
  });

  it('@AuthenticatedOnly → 200 untuk user login, 401 tanpa token', async () => {
    const { token } = await tokenFor(['SALES']);
    await get('me', token).expect(200);
    await request(app.getHttpServer()).get('/api/v1/probe/me').expect(401);
  });

  it('SALES ke route users.manage → 403; SUPER_ADMIN → 200', async () => {
    const sales = await tokenFor(['SALES']);
    const admin = await tokenFor(['SUPER_ADMIN']);
    await get('admin', sales.token).expect(403);
    await get('admin', admin.token).expect(200);
  });

  it('user dinonaktifkan saat token masih berlaku → 401 pada request berikutnya', async () => {
    const { id, token } = await tokenFor(['SALES']);
    await get('me', token).expect(200);
    await prisma.user.update({ where: { id }, data: { isActive: false } });
    await get('me', token).expect(401);
  });

  it('role dicabut saat token berlaku → 403 pada request berikutnya', async () => {
    const { id, token } = await tokenFor(['SUPER_ADMIN']);
    await get('admin', token).expect(200);
    await prisma.user.update({ where: { id }, data: { roles: ['SALES'] } });
    await get('admin', token).expect(403);
  });

  it('GET /auth/me tetap bisa diakses user login', async () => {
    const { token } = await tokenFor(['WAREHOUSE']);
    await request(app.getHttpServer()).get('/api/v1/auth/me').set('Authorization', `Bearer ${token}`).expect(200);
  });

  it('health tetap publik', async () => {
    await request(app.getHttpServer()).get('/api/v1/health').expect(200);
  });
});
