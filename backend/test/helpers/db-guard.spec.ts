import { assertDbTestAllowed } from './db-guard';

describe('assertDbTestAllowed', () => {
  it('menolak bila ALLOW_E2E_ON_DB tidak "true"', () => {
    expect(() => assertDbTestAllowed({})).toThrow('ALLOW_E2E_ON_DB must be "true"');
    expect(() => assertDbTestAllowed({ ALLOW_E2E_ON_DB: '1' })).toThrow();
  });

  it('mengizinkan bila "true"', () => {
    expect(() => assertDbTestAllowed({ ALLOW_E2E_ON_DB: 'true' })).not.toThrow();
  });
});
