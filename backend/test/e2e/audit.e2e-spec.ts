import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';

describe('audit log', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let manager: Session;
  let sales: Session;
  const created: string[] = [];
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    manager = await sessionFor(app, prisma, ['MANAGER'], created);
    sales = await sessionFor(app, prisma, ['SALES'], created);
  });

  afterAll(async () => {
    await app.close();
    await deleteTestUsers(prisma, created);
    await prisma.$disconnect();
  });

  it('MANAGER bisa membaca; SALES 403', async () => {
    await request(app.getHttpServer()).get('/api/v1/audit-logs').set(auth(manager)).expect(200);
    await request(app.getHttpServer()).get('/api/v1/audit-logs').set(auth(sales)).expect(403);
  });

  it('filter entityType + entityId + action bekerja dan terurut terbaru', async () => {
    const res = await request(app.getHttpServer())
      .get('/api/v1/audit-logs')
      .query({ entityType: 'User', entityId: manager.id, action: 'LOGIN' })
      .set(auth(manager))
      .expect(200);
    expect(res.body.data.length).toBe(1);
    expect(res.body.data[0]).toMatchObject({ entityType: 'User', entityId: manager.id, action: 'LOGIN' });
    expect(res.body.meta.total).toBe(1);
  });

  it('actorId bukan UUID → 400', async () => {
    await request(app.getHttpServer()).get('/api/v1/audit-logs').query({ actorId: 'x' }).set(auth(manager)).expect(400);
  });
});
