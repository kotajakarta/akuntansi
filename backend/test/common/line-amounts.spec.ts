import { UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '../../src/generated/prisma/client';
import {
  allocateHeaderDiscount,
  computeLine,
  prorateLine,
  sumTotals,
  type TaxSnapshot,
} from '../../src/common/documents/line-amounts';

const d = (v: string): Prisma.Decimal => new Prisma.Decimal(v);
const ppn12: TaxSnapshot = {
  taxRateId: '00000000-0000-0000-0000-000000000001',
  ratePercent: d('12'),
  dppNumerator: 11,
  dppDenominator: 12,
};

describe('line-amounts', () => {
  it('PPN 12% DPP 11/12 dengan diskon 10%', () => {
    const r = computeLine({ qty: d('3'), unitPrice: d('33333.3333'), discountPercent: d('10'), tax: ppn12 });
    expect([r.lineSubtotal, r.discountAmount, r.dppAmount, r.taxAmount, r.lineTotal].map(String)).toEqual([
      '100000',
      '10000',
      '82500',
      '9900',
      '99900',
    ]);
  });

  it('tanpa pajak: dpp & tax 0, lineTotal = net', () => {
    const r = computeLine({ qty: d('2'), unitPrice: d('1500'), discountPercent: d('0'), tax: null });
    expect([r.lineSubtotal, r.discountAmount, r.dppAmount, r.taxAmount, r.lineTotal].map(String)).toEqual([
      '3000',
      '0',
      '0',
      '0',
      '3000',
    ]);
  });

  it('diskon 100% menghasilkan lineTotal 0; extraDiscount melebihi net melempar 422', () => {
    const zero = computeLine({ qty: d('5'), unitPrice: d('1000'), discountPercent: d('100'), tax: ppn12 });
    expect(zero.lineTotal.toString()).toBe('0');
    expect(zero.taxAmount.toString()).toBe('0');
    expect(() =>
      computeLine({ qty: d('1'), unitPrice: d('1000'), discountPercent: d('50'), extraDiscount: d('500.01'), tax: null }),
    ).toThrow(UnprocessableEntityException);
  });

  it('allocateHeaderDiscount membagi proporsional dan sisa ke baris terbesar', () => {
    expect(allocateHeaderDiscount([d('100'), d('200'), d('300')], d('100')).map(String)).toEqual(['16.67', '33.33', '50']);
  });

  it('allocateHeaderDiscount: total porsi selalu sama dengan amount', () => {
    const parts = allocateHeaderDiscount([d('33.33'), d('33.33'), d('33.33')], d('10'));
    const total = parts.reduce((sum, x) => sum.add(x), d('0'));
    expect(total.toString()).toBe('10');
    expect(parts.map(String)).toEqual(['3.34', '3.33', '3.33']);
  });

  it('allocateHeaderDiscount > total net melempar 422; amount 0 menghasilkan nol semua', () => {
    expect(() => allocateHeaderDiscount([d('100'), d('200')], d('300.01'))).toThrow(UnprocessableEntityException);
    expect(allocateHeaderDiscount([d('100'), d('200')], d('0')).map(String)).toEqual(['0', '0']);
  });

  it('sumTotals: grandTotal = subtotal - discountTotal + taxTotal', () => {
    const a = computeLine({ qty: d('2'), unitPrice: d('10000'), discountPercent: d('5'), tax: ppn12 });
    const b = computeLine({ qty: d('1'), unitPrice: d('5000'), discountPercent: d('0'), tax: null });
    const totals = sumTotals([a, b]);
    expect(totals.subtotal.toString()).toBe('25000');
    expect(totals.discountTotal.toString()).toBe('1000');
    expect(totals.dppTotal.toString()).toBe(a.dppAmount.toString());
    expect(totals.taxTotal.toString()).toBe(a.taxAmount.toString());
    expect(totals.grandTotal.toString()).toBe(totals.subtotal.sub(totals.discountTotal).add(totals.taxTotal).toString());
  });

  it('prorateLine: retur 1 dari 3 lalu 2 sisanya -> total dua retur sama dengan nilai baris persis', () => {
    const line = {
      ...computeLine({ qty: d('3'), unitPrice: d('3333.3333'), discountPercent: d('0'), tax: ppn12 }),
      baseQty: d('3'),
    };
    const empty = {
      baseQty: d('0'),
      lineSubtotal: d('0'),
      discountAmount: d('0'),
      dppAmount: d('0'),
      taxAmount: d('0'),
      lineTotal: d('0'),
    };
    const r1 = prorateLine(line, d('1'), empty, ppn12);
    expect(r1.lineSubtotal.toString()).toBe('3333.33');
    const r2 = prorateLine(line, d('2'), { ...r1, baseQty: d('1') }, ppn12);
    expect(r2.lineSubtotal.toString()).toBe('6666.67');
    expect(r1.lineSubtotal.add(r2.lineSubtotal).toString()).toBe(line.lineSubtotal.toString());
    expect(r1.dppAmount.add(r2.dppAmount).toString()).toBe(line.dppAmount.toString());
    expect(r1.taxAmount.add(r2.taxAmount).toString()).toBe(line.taxAmount.toString());
    expect(r1.lineTotal.add(r2.lineTotal).toString()).toBe(line.lineTotal.toString());
  });
});
