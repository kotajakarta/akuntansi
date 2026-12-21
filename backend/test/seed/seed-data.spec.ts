import { AccountMappingKey, DocumentType } from '../../src/generated/prisma/enums';
import { ACCOUNT_MAPPING_TEMPLATE } from '../../prisma/seed-data/account-mappings';
import { COA_TEMPLATE } from '../../prisma/seed-data/coa';
import { DOCUMENT_FORMAT_TEMPLATE } from '../../prisma/seed-data/document-formats';
import { PRICE_LIST_TEMPLATE } from '../../prisma/seed-data/price-lists';
import { TAX_RATE_TEMPLATE } from '../../prisma/seed-data/tax-rates';
import { UOM_TEMPLATE } from '../../prisma/seed-data/uoms';
import { WAREHOUSE_TEMPLATE } from '../../prisma/seed-data/warehouses';

const byCode = new Map(COA_TEMPLATE.map((a) => [a.code, a]));

describe('template COA', () => {
  it('kode akun unik', () => {
    expect(byCode.size).toBe(COA_TEMPLATE.length);
  });

  it('setiap parentCode ada dan merupakan akun header', () => {
    for (const account of COA_TEMPLATE) {
      if (account.parentCode === null) continue;
      const parent = byCode.get(account.parentCode);
      expect(parent).toBeDefined();
      expect(parent?.isPostable).toBe(false);
    }
  });

  it('akun anak bertipe sama dengan induknya', () => {
    for (const account of COA_TEMPLATE) {
      if (account.parentCode === null) continue;
      expect([account.code, account.type]).toEqual([account.code, byCode.get(account.parentCode)?.type]);
    }
  });

  it('memuat akun inti dengan saldo normal yang benar', () => {
    expect(byCode.get('1-1400')).toMatchObject({ name: 'Persediaan Barang Dagang', type: 'ASSET', normalBalance: 'DEBIT' });
    expect(byCode.get('2-1200')).toMatchObject({ name: 'Barang Diterima Belum Ditagih', type: 'LIABILITY', normalBalance: 'CREDIT' });
    expect(byCode.get('4-2000')).toMatchObject({ type: 'REVENUE', normalBalance: 'DEBIT' });
    expect(byCode.get('4-3000')).toMatchObject({ type: 'REVENUE', normalBalance: 'DEBIT' });
    expect(byCode.get('7-1000')).toMatchObject({ type: 'EXPENSE', normalBalance: 'DEBIT' });
  });
});

describe('template pemetaan akun', () => {
  it('setiap AccountMappingKey menunjuk akun postable', () => {
    for (const key of Object.values(AccountMappingKey)) {
      const account = byCode.get(ACCOUNT_MAPPING_TEMPLATE[key]);
      expect([key, account?.isPostable]).toEqual([key, true]);
    }
  });

  it('pemetaan sesuai spec', () => {
    expect(ACCOUNT_MAPPING_TEMPLATE).toEqual({
      INVENTORY: '1-1400', GRNI: '2-1200', AP: '2-1100', AR: '1-1300', SALES: '4-1000',
      SALES_DISCOUNT: '4-3000', SALES_RETURN: '4-2000', COGS: '5-1000', PPN_IN: '1-1500',
      PPN_OUT: '2-1300', INVENTORY_ADJUSTMENT: '5-2000', ROUNDING: '7-1000',
    });
  });
});

describe('template lain', () => {
  it('setiap DocumentType punya prefix unik', () => {
    const types = Object.values(DocumentType);
    expect(Object.keys(DOCUMENT_FORMAT_TEMPLATE).sort()).toEqual([...types].sort());
    const prefixes = Object.values(DOCUMENT_FORMAT_TEMPLATE);
    expect(new Set(prefixes).size).toBe(prefixes.length);
    expect(DOCUMENT_FORMAT_TEMPLATE.PAYMENT_IN).toBe('RCV');
    expect(DOCUMENT_FORMAT_TEMPLATE.PAYMENT_OUT).toBe('PAY');
  });

  it('tepat satu tarif pajak default, aktif, yaitu PPN12_DPP1112', () => {
    const defaults = TAX_RATE_TEMPLATE.filter((t) => t.isDefault);
    expect(defaults).toHaveLength(1);
    expect(defaults[0]).toMatchObject({
      code: 'PPN12_DPP1112', ratePercent: '12', dppNumerator: 11, dppDenominator: 12, isActive: true,
    });
  });

  it('gudang utama NORMAL dan gudang rusak DAMAGED', () => {
    expect(WAREHOUSE_TEMPLATE).toEqual([
      { code: 'GU', name: 'Gudang Utama', type: 'NORMAL' },
      { code: 'GR', name: 'Gudang Barang Rusak', type: 'DAMAGED' },
    ]);
  });

  it('UOM dan price list sesuai spec', () => {
    expect(UOM_TEMPLATE.map((u) => u.code)).toEqual(
      ['PCS', 'DUS', 'LUSIN', 'PAK', 'KG', 'GRAM', 'LITER', 'METER', 'UNIT', 'SET'],
    );
    expect(PRICE_LIST_TEMPLATE.map((p) => p.code)).toEqual(['GROSIR', 'RETAIL']);
  });
});
