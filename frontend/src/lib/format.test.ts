import { describe, expect, it } from 'vitest';
import { formatCurrency, formatDate, formatNumber, stripEmpty } from './format';
import { cn } from './utils';

describe('format & utils', () => {
  it('formatCurrency memformat IDR dalam locale id-ID', () => {
    const out = formatCurrency('1500000');
    expect(out).toMatch(/Rp\s?1\.500\.000/);
    expect(formatCurrency('12345.5')).toMatch(/Rp\s?12\.345,5/);
    expect(formatCurrency(null)).toBe('-');
  });

  it('formatNumber memformat desimal tanpa trailing zero berlebihan', () => {
    expect(formatNumber('12.5000')).toBe('12,5');
    expect(formatNumber('1000')).toBe('1.000');
  });

  it('formatDate memformat tanggal ISO ke id-ID', () => {
    expect(formatDate('2026-12-21')).toMatch(/21\s+Des\s+2026/i);
    expect(formatDate(null)).toBe('-');
  });

  it('stripEmpty menghapus string kosong dan undefined tapi menjaga null/false/0', () => {
    expect(stripEmpty({ a: '', b: '  ', c: 'ok', d: null, e: false, f: 0, g: undefined })).toEqual({
      c: 'ok',
      d: null,
      e: false,
      f: 0,
    });
  });

  it('cn menggabungkan class Tailwind dengan benar', () => {
    expect(cn('px-2 py-1', 'px-4')).toBe('py-1 px-4');
  });
});
