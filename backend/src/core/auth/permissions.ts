import type { Role } from '../../generated/prisma/enums';

/** Daftar permission. Fase berikutnya menambah entri di sini. */
export const PERMISSIONS = ['users.read', 'users.manage', 'settings.read', 'settings.manage', 'audit.read'] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  SUPER_ADMIN: PERMISSIONS,
  MANAGER: ['users.read', 'settings.read', 'audit.read'],
  PURCHASING: ['settings.read'],
  WAREHOUSE: ['settings.read'],
  SALES: ['settings.read'],
  FINANCE: ['settings.read'],
};

export function permissionsOf(roles: readonly Role[]): Set<Permission> {
  return new Set(roles.flatMap((role) => ROLE_PERMISSIONS[role]));
}
