import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createE2eApp } from '../helpers/e2e-app';

describe('hardening HTTP', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createE2eApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('header keamanan aktif', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeDefined();
    expect(res.headers['strict-transport-security']).toBeDefined();
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('CORS: origin terdaftar diizinkan dengan credentials, origin asing tidak', async () => {
    const allowed = await request(app.getHttpServer()).get('/api/v1/health').set('Origin', 'http://localhost:5173');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');
    const foreign = await request(app.getHttpServer()).get('/api/v1/health').set('Origin', 'https://jahat.example');
    expect(foreign.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('login ke-6 dalam semenit dari IP yang sama → 429 berformat standar', async () => {
    const ip = '203.0.113.77';
    for (let i = 0; i < 5; i += 1) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('X-Forwarded-For', ip)
        .send({ username: 'tidak-ada-user', password: 'salah-sekali-123' })
        .expect(401);
    }
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', ip)
      .send({ username: 'tidak-ada-user', password: 'salah-sekali-123' })
      .expect(429);
    expect(res.body).toEqual({ success: false, message: 'Terlalu banyak permintaan, coba lagi nanti', data: null, meta: null });
  });

  it('body JSON > 1MB → 413; ~500KB tidak ditolak karena ukuran', async () => {
    const big = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ username: 'x'.repeat(1_200_000), password: 'p' }));
    expect(big.status).toBe(413);
    const medium = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ username: 'x'.repeat(500_000), password: 'p' }));
    expect(medium.status).toBe(400);
  });

  it('Swagger tersedia saat SWAGGER_ENABLED=true', async () => {
    const res = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    expect(res.body.openapi).toMatch(/^3\./);
    expect(Object.keys(res.body.paths as Record<string, unknown>)).toContain('/api/v1/auth/login');
  });
});

describe('TRUST_PROXY=0 (akses langsung tanpa proxy)', () => {
  it('X-Forwarded-For palsu tidak bisa dipakai menghindari rate limit login', async () => {
    const app = await createE2eApp({ configOverrides: { TRUST_PROXY: 0 } });
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 6; i += 1) {
        const res = await request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', `198.51.100.${i + 1}`)
          .send({ username: 'tidak-ada-user', password: 'salah-sekali-123' });
        statuses.push(res.status);
      }
      expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
      expect(statuses[5]).toBe(429);
    } finally {
      await app.close();
    }
  });
});

describe('Swagger dimatikan', () => {
  it('404 saat SWAGGER_ENABLED=false', async () => {
    const app = await createE2eApp({ configOverrides: { SWAGGER_ENABLED: false } });
    try {
      await request(app.getHttpServer()).get('/api/docs-json').expect(404);
    } finally {
      await app.close();
    }
  });
});
