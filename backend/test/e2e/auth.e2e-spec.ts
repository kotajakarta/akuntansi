import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { createE2eApp } from '../helpers/e2e-app';
import { cookiePair, setCookieFor } from '../helpers/http';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { createTestUser, deleteTestUsers, type TestUser } from '../helpers/test-users';

const INVALID = 'Username atau password salah';

describe('auth', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  const created: string[] = [];

  const newUser = async (opts: { isActive?: boolean } = {}): Promise<TestUser> => {
    const user = await createTestUser(prisma, { roles: ['SALES'], ...opts });
    created.push(user.id);
    return user;
  };
  const login = (username: string, password: string): request.Test =>
    request(app.getHttpServer()).post('/api/v1/auth/login').send({ username, password });

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
  });

  afterAll(async () => {
    await app.close();
    await deleteTestUsers(prisma, created);
    await prisma.$disconnect();
  });

  it('login sukses → accessToken & user, refresh token hanya di cookie HttpOnly', async () => {
    const user = await newUser();
    const res = await login(user.username, user.password).expect(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({ expiresIn: 900, user: { id: user.id, username: user.username, roles: ['SALES'] } });
    expect(typeof res.body.data.accessToken).toBe('string');
    expect(JSON.stringify(res.body)).not.toContain('refreshToken');
    const cookie = setCookieFor(res, 'rt') ?? '';
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/api\/v1\/auth/);
  });

  it('login dengan email (huruf besar) juga bisa', async () => {
    const user = await newUser();
    await login(user.email.toUpperCase(), user.password).expect(200);
  });

  it('password salah dan user tidak ada → 401 dengan pesan identik', async () => {
    const user = await newUser();
    const wrong = await login(user.username, 'salah-sekali-123').expect(401);
    const missing = await login('tidak-ada-user-xyz', 'salah-sekali-123').expect(401);
    expect(wrong.body.message).toBe(INVALID);
    expect(missing.body.message).toBe(INVALID);
  });

  it('DTO tidak valid → 400 Validasi gagal dengan errors per field', async () => {
    const res = await request(app.getHttpServer()).post('/api/v1/auth/login').send({}).expect(400);
    expect(res.body.message).toBe('Validasi gagal');
    const fields = (res.body.errors as { field: string }[]).map((e) => e.field).sort();
    expect(fields).toEqual(['password', 'username']);
  });

  it('field asing (mass assignment) ditolak', async () => {
    const user = await newUser();
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ username: user.username, password: user.password, roles: ['SUPER_ADMIN'] })
      .expect(400);
  });

  it('5 kali gagal → akun terkunci walau password benar', async () => {
    const user = await newUser();
    for (let i = 0; i < 5; i += 1) await login(user.username, 'salah-sekali-123').expect(401);
    const res = await login(user.username, user.password).expect(401);
    expect(res.body.message).toBe(INVALID);
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.lockedUntil?.getTime()).toBeGreaterThan(Date.now());
  });

  it('user nonaktif tidak bisa login', async () => {
    const user = await newUser({ isActive: false });
    await login(user.username, user.password).expect(401);
  });

  it('refresh merotasi cookie; token lama tidak berlaku lagi', async () => {
    const user = await newUser();
    const first = await login(user.username, user.password).expect(200);
    const oldCookie = cookiePair(first, 'rt');
    const refreshed = await request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', oldCookie).expect(200);
    const newCookie = cookiePair(refreshed, 'rt');
    expect(newCookie).not.toBe(oldCookie);
    expect(typeof refreshed.body.data.accessToken).toBe('string');
    await request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', oldCookie).expect(401);
  });

  it('reuse token lama mencabut seluruh family (token baru ikut ditolak)', async () => {
    const user = await newUser();
    const first = await login(user.username, user.password).expect(200);
    const oldCookie = cookiePair(first, 'rt');
    const refreshed = await request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', oldCookie).expect(200);
    const newCookie = cookiePair(refreshed, 'rt');
    await request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', oldCookie).expect(401);
    await request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', newCookie).expect(401);
    const audit = await prisma.auditLog.findFirst({ where: { action: 'TOKEN_REUSE', entityId: user.id } });
    expect(audit).not.toBeNull();
  });

  it('refresh tanpa cookie → 401', async () => {
    await request(app.getHttpServer()).post('/api/v1/auth/refresh').expect(401);
  });

  it('logout mencabut refresh token dan menghapus cookie', async () => {
    const user = await newUser();
    const first = await login(user.username, user.password).expect(200);
    const cookie = cookiePair(first, 'rt');
    const out = await request(app.getHttpServer()).post('/api/v1/auth/logout').set('Cookie', cookie).expect(200);
    expect(setCookieFor(out, 'rt')).toMatch(/Expires=Thu, 01 Jan 1970/);
    await request(app.getHttpServer()).post('/api/v1/auth/refresh').set('Cookie', cookie).expect(401);
  });

  it('GET /me tanpa token → 401; dengan token → AuthUser', async () => {
    await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401);
    const user = await newUser();
    const res = await login(user.username, user.password).expect(200);
    const me = await request(app.getHttpServer())
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${res.body.data.accessToken as string}`)
      .expect(200);
    expect(me.body.data).toEqual({ id: user.id, username: user.username, fullName: `Test ${user.username}`, roles: ['SALES'] });
  });

  it('login mencatat audit LOGIN dan LOGIN_FAILED tanpa username yang diketik', async () => {
    const user = await newUser();
    await login(user.username, user.password).expect(200);
    expect(await prisma.auditLog.count({ where: { action: 'LOGIN', entityId: user.id } })).toBe(1);
    await login('username-rahasia-tak-ada', 'salah-sekali-123').expect(401);
    const failed = await prisma.auditLog.findFirstOrThrow({ where: { action: 'LOGIN_FAILED', entityId: 'unknown' }, orderBy: { createdAt: 'desc' } });
    expect(JSON.stringify(failed)).not.toContain('username-rahasia-tak-ada');
  });

  it('health tetap publik', async () => {
    await request(app.getHttpServer()).get('/api/v1/health').expect(200);
  });
});
