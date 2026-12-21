import { readSeedAdminEnv } from '../../prisma/seed-runner';

const strong = 'kata-sandi-kuat-123';

describe('readSeedAdminEnv', () => {
  it('menolak password < 12 karakter tanpa membocorkan nilainya', () => {
    const env = { SEED_ADMIN_EMAIL: 'admin@contoh.co.id', SEED_ADMIN_PASSWORD: 'pendek' };
    expect(() => readSeedAdminEnv(env)).toThrow(/SEED_ADMIN_PASSWORD/);
    try {
      readSeedAdminEnv(env);
    } catch (error: unknown) {
      expect((error as Error).message).not.toContain('pendek');
    }
  });

  it('menolak password kosong', () => {
    expect(() => readSeedAdminEnv({ SEED_ADMIN_EMAIL: 'admin@contoh.co.id' })).toThrow(/SEED_ADMIN_PASSWORD/);
  });

  it('menolak email tidak valid', () => {
    expect(() => readSeedAdminEnv({ SEED_ADMIN_EMAIL: 'bukan-email', SEED_ADMIN_PASSWORD: strong })).toThrow(/SEED_ADMIN_EMAIL/);
  });

  it('username default superadmin', () => {
    expect(readSeedAdminEnv({ SEED_ADMIN_EMAIL: 'admin@contoh.co.id', SEED_ADMIN_PASSWORD: strong })).toEqual({
      username: 'superadmin',
      email: 'admin@contoh.co.id',
      password: strong,
    });
  });

  it('memakai SEED_ADMIN_USERNAME bila diisi', () => {
    const result = readSeedAdminEnv({
      SEED_ADMIN_USERNAME: 'pemilik', SEED_ADMIN_EMAIL: 'admin@contoh.co.id', SEED_ADMIN_PASSWORD: strong,
    });
    expect(result.username).toBe('pemilik');
  });
});
