export type AccountType = 'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE';
export type NormalBalance = 'DEBIT' | 'CREDIT';

export type CoaAccount = {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  normalBalance: NormalBalance;
  parentId: string | null;
  isPostable: boolean;
  isActive: boolean;
  isSystem: boolean;
  hasJournals: boolean;
};

export type CoaTreeRow = { item: CoaAccount; depth: number };

export const ACCOUNT_TYPES: readonly AccountType[] = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'];

export function normalBalanceOf(type: AccountType): NormalBalance {
  return type === 'ASSET' || type === 'EXPENSE' ? 'DEBIT' : 'CREDIT';
}

const byCode = (a: CoaAccount, b: CoaAccount): number => a.code.localeCompare(b.code, undefined, { numeric: true });

/**
 * Urutan tampilan pohon: tiap akun diikuti sub-akunnya (urut kode).
 * Akun yang induknya tidak ada di daftar tampil di akar; data siklik tetap tampil sekali.
 */
export function buildCoaTree(items: readonly CoaAccount[]): CoaTreeRow[] {
  const ids = new Set(items.map((item) => item.id));
  const children = new Map<string, CoaAccount[]>();
  for (const item of items) {
    if (item.parentId && ids.has(item.parentId)) {
      const list = children.get(item.parentId) ?? [];
      list.push(item);
      children.set(item.parentId, list);
    }
  }
  const rows: CoaTreeRow[] = [];
  const visited = new Set<string>();
  const visit = (item: CoaAccount, depth: number): void => {
    if (visited.has(item.id)) return;
    visited.add(item.id);
    rows.push({ item, depth });
    for (const child of [...(children.get(item.id) ?? [])].sort(byCode)) visit(child, depth + 1);
  };
  const sorted = [...items].sort(byCode);
  for (const item of sorted) if (!item.parentId || !ids.has(item.parentId)) visit(item, 0);
  for (const item of sorted) visit(item, 0);
  return rows;
}
