import type { AccountMappingKey } from '../../src/generated/prisma/enums';

/** Kunci sistem → kode akun di COA_TEMPLATE (spec §8.1). */
export const ACCOUNT_MAPPING_TEMPLATE: Readonly<Record<AccountMappingKey, string>> = {
  INVENTORY: '1-1400',
  GRNI: '2-1200',
  AP: '2-1100',
  AR: '1-1300',
  SALES: '4-1000',
  SALES_DISCOUNT: '4-3000',
  SALES_RETURN: '4-2000',
  COGS: '5-1000',
  PPN_IN: '1-1500',
  PPN_OUT: '2-1300',
  INVENTORY_ADJUSTMENT: '5-2000',
  ROUNDING: '7-1000',
};
