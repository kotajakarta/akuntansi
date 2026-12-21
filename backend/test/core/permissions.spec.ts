import { Role } from '../../src/generated/prisma/enums';
import { PERMISSIONS, permissionsOf, ROLE_PERMISSIONS } from '../../src/core/auth/permissions';

describe('permissions', () => {
  it('SUPER_ADMIN memiliki semua permission', () => {
    expect([...permissionsOf(['SUPER_ADMIN'])].sort()).toEqual([...PERMISSIONS].sort());
  });

  it('MANAGER tidak punya users.manage / settings.manage', () => {
    const perms = permissionsOf(['MANAGER']);
    expect(perms.has('users.read')).toBe(true);
    expect(perms.has('audit.read')).toBe(true);
    expect(perms.has('users.manage')).toBe(false);
    expect(perms.has('settings.manage')).toBe(false);
  });

  it('role operasional hanya settings.read', () => {
    for (const role of ['PURCHASING', 'WAREHOUSE', 'SALES', 'FINANCE'] as const) {
      expect([...permissionsOf([role])]).toEqual(['settings.read']);
    }
  });

  it('gabungan role menggabungkan permission', () => {
    expect(permissionsOf(['SALES', 'MANAGER']).has('audit.read')).toBe(true);
  });

  it('setiap Role terdefinisi', () => {
    expect(Object.keys(ROLE_PERMISSIONS).sort()).toEqual(Object.values(Role).sort());
  });
});
