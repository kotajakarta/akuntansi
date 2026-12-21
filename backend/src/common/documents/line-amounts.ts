import { UnprocessableEntityException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { roundMoney } from '../validation/decimal';

export type TaxSnapshot = {
  taxRateId: string;
  ratePercent: Prisma.Decimal;
  dppNumerator: number;
  dppDenominator: number;
};

export type LineInput = {
  qty: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  discountPercent: Prisma.Decimal;
  extraDiscount?: Prisma.Decimal;
  tax: TaxSnapshot | null;
};

export type LineAmounts = {
  lineSubtotal: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  dppAmount: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  lineTotal: Prisma.Decimal;
};

export type DocumentTotals = {
  subtotal: Prisma.Decimal;
  discountTotal: Prisma.Decimal;
  dppTotal: Prisma.Decimal;
  taxTotal: Prisma.Decimal;
  grandTotal: Prisma.Decimal;
};

const ZERO = new Prisma.Decimal(0);
const HUNDRED = new Prisma.Decimal(100);

function taxFromNet(net: Prisma.Decimal, tax: TaxSnapshot | null): { dppAmount: Prisma.Decimal; taxAmount: Prisma.Decimal } {
  if (!tax || net.isZero()) return { dppAmount: ZERO, taxAmount: ZERO };
  const dppAmount = roundMoney(net.mul(tax.dppNumerator).div(tax.dppDenominator));
  const taxAmount = roundMoney(dppAmount.mul(tax.ratePercent).div(HUNDRED));
  return { dppAmount, taxAmount };
}

/** Hitung subtotal, diskon, DPP, PPN, dan total baris dokumen. */
export function computeLine(input: LineInput): LineAmounts {
  const lineSubtotal = roundMoney(input.qty.mul(input.unitPrice));
  const percentDiscount = roundMoney(lineSubtotal.mul(input.discountPercent).div(HUNDRED));
  const discountAmount = roundMoney(percentDiscount.add(input.extraDiscount ?? ZERO));
  const net = lineSubtotal.sub(discountAmount);
  if (net.isNeg()) throw new UnprocessableEntityException('Diskon melebihi nilai baris');
  const { dppAmount, taxAmount } = taxFromNet(net, input.tax);
  const lineTotal = net.add(taxAmount);
  return { lineSubtotal, discountAmount, dppAmount, taxAmount, lineTotal };
}

/** Alokasi diskon header (nominal) secara proporsional; sisa pembulatan ke baris dengan net terbesar. */
export function allocateHeaderDiscount(nets: readonly Prisma.Decimal[], amount: Prisma.Decimal): Prisma.Decimal[] {
  if (amount.isNeg()) throw new UnprocessableEntityException('Diskon header tidak boleh negatif');
  const totalNet = nets.reduce((sum, n) => sum.add(n), ZERO);
  if (amount.gt(totalNet)) throw new UnprocessableEntityException('Diskon melebihi nilai dokumen');
  if (amount.isZero() || nets.length === 0) return nets.map(() => ZERO);

  const shares = nets.map((net) => roundMoney(amount.mul(net).div(totalNet)));
  const allocated = shares.reduce((sum, s) => sum.add(s), ZERO);
  const remainder = amount.sub(allocated);
  if (!remainder.isZero()) {
    let maxIdx = 0;
    for (let i = 1; i < nets.length; i += 1) {
      const current = nets[i];
      const best = nets[maxIdx];
      if (current && best && current.gt(best)) maxIdx = i;
    }
    const target = shares[maxIdx];
    if (target) shares[maxIdx] = target.add(remainder);
  }
  return shares;
}

/** Jumlahkan nilai baris menjadi total header dokumen. */
export function sumTotals(lines: readonly LineAmounts[]): DocumentTotals {
  const subtotal = lines.reduce((sum, l) => sum.add(l.lineSubtotal), ZERO);
  const discountTotal = lines.reduce((sum, l) => sum.add(l.discountAmount), ZERO);
  const dppTotal = lines.reduce((sum, l) => sum.add(l.dppAmount), ZERO);
  const taxTotal = lines.reduce((sum, l) => sum.add(l.taxAmount), ZERO);
  const grandTotal = subtotal.sub(discountTotal).add(taxTotal);
  return { subtotal, discountTotal, dppTotal, taxTotal, grandTotal };
}

/**
 * Proporsi nilai baris untuk retur penjualan.
 * Jika menghabiskan sisa qty, nilai memakai sisa eksak (nilai baris - yang sudah diretur)
 * agar tidak ada selisih pembulatan 0,01.
 */
export function prorateLine(
  line: LineAmounts & { baseQty: Prisma.Decimal },
  partBaseQty: Prisma.Decimal,
  alreadyReturned: LineAmounts & { baseQty: Prisma.Decimal },
  tax: TaxSnapshot | null,
): LineAmounts {
  const isFinal = alreadyReturned.baseQty.add(partBaseQty).eq(line.baseQty);
  const lineSubtotal = isFinal
    ? line.lineSubtotal.sub(alreadyReturned.lineSubtotal)
    : roundMoney(line.lineSubtotal.mul(partBaseQty).div(line.baseQty));
  const discountAmount = isFinal
    ? line.discountAmount.sub(alreadyReturned.discountAmount)
    : roundMoney(line.discountAmount.mul(partBaseQty).div(line.baseQty));
  const net = lineSubtotal.sub(discountAmount);
  const { dppAmount, taxAmount } = isFinal
    ? { dppAmount: line.dppAmount.sub(alreadyReturned.dppAmount), taxAmount: line.taxAmount.sub(alreadyReturned.taxAmount) }
    : taxFromNet(net, tax);
  const lineTotal = net.add(taxAmount);
  return { lineSubtotal, discountAmount, dppAmount, taxAmount, lineTotal };
}
