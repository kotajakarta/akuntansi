import { describe, expect, it } from 'vitest';
import { terbilangRupiah } from './terbilang';

describe('terbilangRupiah', () => {
  it('mengonversi angka Rupiah Indonesia dengan benar', () => {
    expect(terbilangRupiah('0')).toBe('Nol Rupiah');
    expect(terbilangRupiah('11')).toBe('Sebelas Rupiah');
    expect(terbilangRupiah('100')).toBe('Seratus Rupiah');
    expect(terbilangRupiah('155400')).toBe('Seratus Lima Puluh Lima Ribu Empat Ratus Rupiah');
    expect(terbilangRupiah('1250000')).toBe('Satu Juta Dua Ratus Lima Puluh Ribu Rupiah');
    expect(terbilangRupiah('1000000000')).toBe('Satu Miliar Rupiah');
    expect(terbilangRupiah('1000.50')).toBe('Seribu Rupiah Lima Puluh Sen');
  });
});
