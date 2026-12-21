import type { Role } from '../../generated/prisma/enums';

/** Daftar permission. Fase berikutnya menambah entri di sini. */
export const PERMISSIONS = [
  'users.read',
  'users.manage',
  'settings.read',
  'settings.manage',
  'audit.read',
  'master.read',
  'master.manage',
  'products.manage',
  'suppliers.manage',
  'customers.manage',
  'customers.terms',
  'pricelists.manage',
  'inventory.read',
  'inventory.adjust',
  'inventory.approve',
  'inventory.transfer',
  'purchasing.read',
  'purchasing.manage',
  'purchasing.approve',
  'purchasing.receive',
  'purchasing.bill',
  'sales.read',
  'sales.manage',
  'sales.price_override',
  'sales.deliver',
  'sales.invoice',
  'sales.return',
  'finance.read',
  'finance.payment',
  'finance.cashbank',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  SUPER_ADMIN: PERMISSIONS,
  MANAGER: PERMISSIONS.filter((permission) => permission !== 'users.manage' && permission !== 'settings.manage'),
  PURCHASING: [
    'settings.read',
    'master.read',
    'products.manage',
    'suppliers.manage',
    'inventory.read',
    'purchasing.read',
    'purchasing.manage',
    'purchasing.receive',
  ],
  WAREHOUSE: [
    'settings.read',
    'master.read',
    'inventory.read',
    'inventory.adjust',
    'inventory.transfer',
    'purchasing.read',
    'purchasing.receive',
    'sales.read',
    'sales.deliver',
    'sales.return',
  ],
  SALES: [
    'settings.read',
    'master.read',
    'customers.manage',
    'inventory.read',
    'sales.read',
    'sales.manage',
    'sales.invoice',
    'sales.return',
  ],
  FINANCE: [
    'settings.read',
    'master.read',
    'customers.terms',
    'inventory.read',
    'purchasing.read',
    'purchasing.bill',
    'sales.read',
    'sales.invoice',
    'finance.read',
    'finance.payment',
    'finance.cashbank',
  ],
};

export function permissionsOf(roles: readonly Role[]): Set<Permission> {
  return new Set(roles.flatMap((role) => ROLE_PERMISSIONS[role]));
}
