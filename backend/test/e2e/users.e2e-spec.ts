import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { cookiePair } from '../helpers/http';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';

describe('users', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let admin: Session;
  let manager: Session;
  const created: string[] = [];
  const tag = `u${Date.now().toString(36)}`;
  let seq = 0;

  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const newPayload = () => {
    seq += 1;
    return {
      username: `${tag}.n${seq}`,
      email: `${tag}.n${seq}@test.local`,
      fullName: `Pengguna ${seq}`,
      password: `Pw-${randomBytes(9).toString('base64url')}`,
      roles: ['SALES'],
    };
  };
  const createUser = async (payload = newPayload()) => {
    const res = await request(app.getHttpServer()).post('/api/v1/users').set(auth(admin)).send(payload).expect(201);
    created.push(res.body.data.id as string);
    return { payload, body: res.body };
  };

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    admin = await sessionFor(app, prisma, ['SUPER_ADMIN'], created);
    manager = await sessionFor(app, prisma, ['MANAGER'], created);
  });

  afterAll(async () => {
    await app.close();
    await deleteTestUsers(prisma, created);
    await prisma.$disconnect();
  });

  it('SUPER_ADMIN membuat user → 201 tanpa passwordHash; audit CREATE tercatat', async () => {
    const { payload, body } = await createUser();
    expect(body.data).toMatchObject({ username: payload.username, email: payload.email, roles: ['SALES'], isActive: true });
    expect(JSON.stringify(body)).not.toMatch(/passwordHash|argon2/);
    const audit = await prisma.auditLog.findFirst({ where: { action: 'CREATE', entityType: 'User', entityId: body.data.id } });
    expect(audit?.actorId).toBe(admin.id);
    expect(JSON.stringify(audit?.after)).not.toContain('argon2');
  });

  it('username duplikat → 409', async () => {
    const { payload } = await createUser();
    await request(app.getHttpServer())
      .post('/api/v1/users')
      .set(auth(admin))
      .send({ ...newPayload(), username: payload.username })
      .expect(409);
  });

  it('password < 12 karakter dan role tidak dikenal → 400', async () => {
    await request(app.getHttpServer()).post('/api/v1/users').set(auth(admin)).send({ ...newPayload(), password: 'pendek' }).expect(400);
    await request(app.getHttpServer()).post('/api/v1/users').set(auth(admin)).send({ ...newPayload(), roles: ['ROOT'] }).expect(400);
  });

  it('MANAGER bisa melihat daftar tapi tidak bisa membuat (403)', async () => {
    await request(app.getHttpServer()).get('/api/v1/users').set(auth(manager)).expect(200);
    await request(app.getHttpServer()).post('/api/v1/users').set(auth(manager)).send(newPayload()).expect(403);
  });

  it('daftar mendukung search, filter role, dan meta pagination', async () => {
    await createUser();
    const res = await request(app.getHttpServer())
      .get('/api/v1/users')
      .query({ search: tag, role: 'SALES', limit: 2, page: 1, sortBy: 'username', sortOrder: 'asc' })
      .set(auth(admin))
      .expect(200);
    expect(res.body.data.length).toBeLessThanOrEqual(2);
    expect(res.body.meta).toMatchObject({ page: 1, limit: 2 });
    expect(res.body.meta.total).toBeGreaterThanOrEqual(2);
    for (const user of res.body.data as { username: string; roles: string[] }[]) {
      expect(user.username).toContain(tag);
      expect(user.roles).toContain('SALES');
    }
  });

  it('sortBy di luar whitelist → 400', async () => {
    await request(app.getHttpServer()).get('/api/v1/users').query({ sortBy: 'passwordHash' }).set(auth(admin)).expect(400);
  });

  it('GET /:id dengan id bukan UUID → 400, tidak ada → 404', async () => {
    await request(app.getHttpServer()).get('/api/v1/users/bukan-uuid').set(auth(admin)).expect(400);
    await request(app.getHttpServer()).get('/api/v1/users/00000000-0000-4000-8000-000000000000').set(auth(admin)).expect(404);
  });

  it('menonaktifkan user mencabut refresh token-nya', async () => {
    const { payload, body } = await createUser();
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: payload.username, password: payload.password })
      .expect(200);
    await request(app.getHttpServer()).patch(`/api/v1/users/${body.data.id as string}`).set(auth(admin)).send({ isActive: false }).expect(200);
    await request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', cookiePair(login, 'rt')).expect(401);
  });

  it('PATCH menolak field asing (username/passwordHash)', async () => {
    const { body } = await createUser();
    await request(app.getHttpServer())
      .patch(`/api/v1/users/${body.data.id as string}`)
      .set(auth(admin))
      .send({ passwordHash: 'x' })
      .expect(400);
  });

  it('reset password mencabut refresh token dan password baru bisa dipakai', async () => {
    const { payload, body } = await createUser();
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: payload.username, password: payload.password })
      .expect(200);
    const newPassword = `Baru-${randomBytes(9).toString('base64url')}`;
    await request(app.getHttpServer())
      .post(`/api/v1/users/${body.data.id as string}/reset-password`)
      .set(auth(admin))
      .send({ newPassword })
      .expect(200);
    await request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', cookiePair(login, 'rt')).expect(401);
    await request(app.getHttpServer()).post('/api/v1/auth/login').send({ username: payload.username, password: newPassword }).expect(200);
  });
});
