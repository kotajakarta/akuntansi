export const ROLES = ['SUPER_ADMIN', 'MANAGER', 'PURCHASING', 'WAREHOUSE', 'SALES', 'FINANCE'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Readonly<Record<Role, string>> = {
  SUPER_ADMIN: 'Super Admin',
  MANAGER: 'Manager',
  PURCHASING: 'Purchasing',
  WAREHOUSE: 'Warehouse',
  SALES: 'Sales',
  FINANCE: 'Finance',
};

/** Harus selalu sinkron dengan backend/src/core/auth/permissions.ts */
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
  'finance.coa',
  'reporting.read',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  SUPER_ADMIN: PERMISSIONS,
  MANAGER: PERMISSIONS.filter((p) => p !== 'users.manage' && p !== 'settings.manage'),
  PURCHASING: [
    'settings.read',
    'master.read',
    'products.manage',
    'suppliers.manage',
    'inventory.read',
    'purchasing.read',
    'purchasing.manage',
    'purchasing.receive',
    'reporting.read',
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
    'reporting.read',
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
    'reporting.read',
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
    'finance.coa',
    'reporting.read',
  ],
};

export function permissionsOf(roles: readonly Role[]): Set<Permission> {
  return new Set(roles.flatMap((role) => ROLE_PERMISSIONS[role] ?? []));
}

export function hasPermission(roles: readonly Role[] | undefined, permission: Permission): boolean {
  if (!roles || roles.length === 0) return false;
  return permissionsOf(roles).has(permission);
}
