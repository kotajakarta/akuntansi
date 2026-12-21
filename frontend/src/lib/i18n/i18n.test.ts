import { beforeEach, describe, expect, it } from 'vitest';
import { localize, translateKey } from '@/lib/i18n/translations';
import { terbilangRupiahLocalized } from '@/lib/terbilang';
import { useLocaleStore } from '@/stores/locale.store';

describe('i18n core', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useLocaleStore.getState().setLocale('id');
  });

  it('mengembalikan terjemahan ID dan EN beserta interpolasi parameter', () => {
    expect(translateKey('id', 'nav.products')).toBe('Produk');
    expect(translateKey('en', 'nav.products')).toBe('Products');
    expect(translateKey('id', 'common.itemsCount', { count: 4 })).toBe('4 baris');
    expect(translateKey('en', 'common.itemsCount', { count: 4 })).toBe('4 lines');
    expect(localize('id', 'Semua Gudang', 'All Warehouses')).toBe('Semua Gudang');
    expect(localize('en', 'Semua Gudang', 'All Warehouses')).toBe('All Warehouses');
  });

  it('menyimpan locale ke localStorage dan menyinkronkan document.documentElement.lang', () => {
    useLocaleStore.getState().setLocale('en');
    expect(useLocaleStore.getState().locale).toBe('en');
    expect(window.localStorage.getItem('mini-erp:locale')).toBe('en');
    expect(document.documentElement.lang).toBe('en');
  });

  it('memformat terbilang dalam bahasa Inggris saat locale EN', () => {
    expect(terbilangRupiahLocalized(1_500_000, 'en')).toBe('One Million Five Hundred Thousand Indonesian Rupiah');
    expect(terbilangRupiahLocalized(1_500_000, 'id')).toBe('Satu Juta Lima Ratus Ribu Rupiah');
  });
});
