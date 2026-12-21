import { describe, expect, it } from 'vitest';
import { calcLinePreview, sumLinesPreview } from './line-calc';

describe('line-calc', () => {
  it('menghitung subtotal, diskon %, DPP 11/12, PPN 12%, dan total baris secara akurat', () => {
    const line = calcLinePreview({
      qty: '2',
      unitPrice: '50000',
      discountPercent: '10',
      taxRatePercent: '12',
      dppNumerator: 11,
      dppDenominator: 12,
    });
    expect(line).toEqual({ subtotal: 100000, discount: 10000, dpp: 82500, tax: 9900, total: 99900 });
  });

  it('menjumlahkan beberapa baris menjadi total header dokumen', () => {
    const totals = sumLinesPreview([
      { qty: '2', unitPrice: '50000', discountPercent: '10', taxRatePercent: '12', dppNumerator: 11, dppDenominator: 12 },
      { qty: '5', unitPrice: '10000', discountPercent: '0', taxRatePercent: '0', dppNumerator: 1, dppDenominator: 1 },
    ]);
    expect(totals).toEqual({ subtotal: 150000, discount: 10000, dpp: 82500, tax: 9900, grandTotal: 149900 });
  });
});
