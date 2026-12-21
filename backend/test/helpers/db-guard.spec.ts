import { assertDbTestAllowed, assertNotProductionDb } from './db-guard';

describe('assertDbTestAllowed', () => {
  it('menolak bila ALLOW_E2E_ON_DB tidak "true"', () => {
    expect(() => assertDbTestAllowed({})).toThrow('ALLOW_E2E_ON_DB must be "true"');
    expect(() => assertDbTestAllowed({ ALLOW_E2E_ON_DB: '1' })).toThrow();
  });

  it('mengizinkan bila "true"', () => {
    expect(() => assertDbTestAllowed({ ALLOW_E2E_ON_DB: 'true' })).not.toThrow();
  });
});

describe('assertNotProductionDb', () => {
  it('menolak bila CompanySetting.environment PRODUCTION', async () => {
    await expect(assertNotProductionDb(async () => 'PRODUCTION')).rejects.toThrow(
      'Refusing to run DB tests: company_settings.environment is PRODUCTION',
    );
  });

  it('mengizinkan DEVELOPMENT atau DB yang belum di-seed', async () => {
    await expect(assertNotProductionDb(async () => 'DEVELOPMENT')).resolves.toBeUndefined();
    await expect(assertNotProductionDb(async () => null)).resolves.toBeUndefined();
  });
});
