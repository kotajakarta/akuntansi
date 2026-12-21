import type { WarehouseType } from '../../src/generated/prisma/enums';

export type WarehouseSeed = { code: string; name: string; type: WarehouseType };

export const WAREHOUSE_TEMPLATE: readonly WarehouseSeed[] = [
  { code: 'GU', name: 'Gudang Utama', type: 'NORMAL' },
  { code: 'GR', name: 'Gudang Barang Rusak', type: 'DAMAGED' },
];
