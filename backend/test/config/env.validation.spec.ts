import { validateEnv } from '../../src/core/config/env.validation';

const base = { DATABASE_URL: 'postgresql://u:p@h:5432/d', JWT_ACCESS_SECRET: 'x'.repeat(32) };

describe('validateEnv', () => {
  it('mengisi nilai default', () => {
    expect(validateEnv(base)).toMatchObject({
      NODE_ENV: 'development',
      PORT: 3000,
      JWT_ACCESS_TTL_SECONDS: 900,
      REFRESH_TOKEN_TTL_DAYS: 7,
      COOKIE_SECURE: true,
      SWAGGER_ENABLED: true,
      CORS_ORIGINS: [],
      TRUST_PROXY: 0,
    });
  });

  it('menolak JWT_ACCESS_SECRET < 32 karakter tanpa membocorkan nilainya', () => {
    const run = (): unknown => validateEnv({ ...base, JWT_ACCESS_SECRET: 'rahasia-pendek' });
    expect(run).toThrow(/JWT_ACCESS_SECRET/);
    try {
      run();
    } catch (error: unknown) {
      expect((error as Error).message).not.toContain('rahasia-pendek');
    }
  });

  it('menolak DATABASE_URL kosong', () => {
    expect(() => validateEnv({ JWT_ACCESS_SECRET: 'x'.repeat(32) })).toThrow(/DATABASE_URL/);
  });

  it('production mewajibkan CORS_ORIGINS dan menolak COOKIE_SECURE=false', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production' })).toThrow(/CORS_ORIGINS/);
    expect(() =>
      validateEnv({ ...base, NODE_ENV: 'production', CORS_ORIGINS: 'https://erp.contoh.co.id', COOKIE_SECURE: 'false' }),
    ).toThrow(/COOKIE_SECURE/);
  });

  it('production mematikan Swagger secara default', () => {
    const env = validateEnv({ ...base, NODE_ENV: 'production', CORS_ORIGINS: 'https://erp.contoh.co.id' });
    expect(env.SWAGGER_ENABLED).toBe(false);
  });

  it('memecah CORS_ORIGINS dengan koma dan trim; mengonversi angka & boolean', () => {
    const env = validateEnv({ ...base, CORS_ORIGINS: 'https://a.co, https://b.co', PORT: '4000', COOKIE_SECURE: 'false' });
    expect(env.CORS_ORIGINS).toEqual(['https://a.co', 'https://b.co']);
    expect(env.PORT).toBe(4000);
    expect(env.COOKIE_SECURE).toBe(false);
  });

  it('TRUST_PROXY menerima jumlah hop 0..5 dan menolak selain itu', () => {
    expect(validateEnv({ ...base, TRUST_PROXY: '1' }).TRUST_PROXY).toBe(1);
    expect(() => validateEnv({ ...base, TRUST_PROXY: 'true' })).toThrow(/TRUST_PROXY/);
    expect(() => validateEnv({ ...base, TRUST_PROXY: '9' })).toThrow(/TRUST_PROXY/);
  });
});
