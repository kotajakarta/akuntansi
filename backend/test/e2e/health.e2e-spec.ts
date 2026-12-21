import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createE2eApp } from '../helpers/e2e-app';

describe('format respons', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createE2eApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('health dibungkus envelope standar', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/health').expect(200);
    expect(res.body).toEqual({ success: true, message: 'OK', data: { status: 'ok', database: 'up' }, meta: null });
  });

  it('route tidak dikenal → 404 berformat standar', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/tidak-ada').expect(404);
    expect(res.body).toMatchObject({ success: false, data: null, meta: null });
    expect(typeof res.body.message).toBe('string');
  });
});
