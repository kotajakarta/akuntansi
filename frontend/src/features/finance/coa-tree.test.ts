import { describe, expect, it } from 'vitest';
import { buildCoaTree, type CoaAccount } from './coa-tree';

const acc = (id: string, code: string, parentId: string | null): CoaAccount => ({
  id,
  code,
  name: code,
  type: 'ASSET',
  normalBalance: 'DEBIT',
  parentId,
  isPostable: parentId !== null,
  isActive: true,
  isSystem: false,
  hasJournals: false,
});

describe('buildCoaTree', () => {
  it('menyusun anak tepat di bawah induk, urut kode, dengan kedalaman', () => {
    const rows = buildCoaTree([
      acc('c2', '1-1200', 'h1'),
      acc('h2', '2-0000', null),
      acc('h1', '1-0000', null),
      acc('c1', '1-1100', 'h1'),
      acc('g1', '1-1110', 'c1'),
    ]);
    expect(rows.map((r) => [r.item.code, r.depth])).toEqual([
      ['1-0000', 0],
      ['1-1100', 1],
      ['1-1110', 2],
      ['1-1200', 1],
      ['2-0000', 0],
    ]);
  });

  it('akun yang induknya tidak ada di daftar (mis. tersaring) tampil di akar', () => {
    const rows = buildCoaTree([acc('c1', '1-1100', 'hilang'), acc('h2', '2-0000', null)]);
    expect(rows.map((r) => [r.item.code, r.depth])).toEqual([
      ['1-1100', 0],
      ['2-0000', 0],
    ]);
  });

  it('data siklik tidak membuat loop tak berujung', () => {
    const rows = buildCoaTree([acc('a', '1', 'b'), acc('b', '2', 'a')]);
    expect(rows).toHaveLength(2);
  });
});
