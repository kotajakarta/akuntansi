import { describe, expect, it } from 'vitest';
import { hasPermission, PERMISSIONS, permissionsOf } from './permissions';

describe('permissions (frontend parity)', () => {
  it('SUPER_ADMIN memegang seluruh permission', () => {
    expect([...permissionsOf(['SUPER_ADMIN'])].sort()).toEqual([...PERMISSIONS].sort());
  });

  it('MANAGER tidak memegang users.manage & settings.manage', () => {
    expect(hasPermission(['MANAGER'], 'master.manage')).toBe(true);
    expect(hasPermission(['MANAGER'], 'users.manage')).toBe(false);
    expect(hasPermission(['MANAGER'], 'settings.manage')).toBe(false);
  });

  it('SALES mengelola customer tapi bukan termin kredit atau produk', () => {
    expect(hasPermission(['SALES'], 'customers.manage')).toBe(true);
    expect(hasPermission(['SALES'], 'customers.terms')).toBe(false);
    expect(hasPermission(['SALES'], 'products.manage')).toBe(false);
  });

  it('FINANCE memegang customers.terms dan finance.payment', () => {
    expect(hasPermission(['FINANCE'], 'customers.terms')).toBe(true);
    expect(hasPermission(['FINANCE'], 'finance.payment')).toBe(true);
    expect(hasPermission(['FINANCE'], 'purchasing.manage')).toBe(false);
  });
});
