export type LinePreviewInput = {
  qty: string;
  unitPrice: string;
  discountPercent?: string;
  taxRatePercent?: string;
  dppNumerator?: number;
  dppDenominator?: number;
};

export type LinePreviewResult = {
  subtotal: number;
  discount: number;
  dpp: number;
  tax: number;
  total: number;
};

export type LinesSummaryPreview = {
  subtotal: number;
  discount: number;
  dpp: number;
  tax: number;
  grandTotal: number;
};

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/** Preview kalkulasi baris dokumen secara real-time di UI (perhitungan resmi tetap oleh backend Decimal). */
export function calcLinePreview(input: LinePreviewInput): LinePreviewResult {
  const qty = Number(input.qty) || 0;
  const price = Number(input.unitPrice) || 0;
  const discPct = Number(input.discountPercent ?? '0') || 0;
  const taxPct = Number(input.taxRatePercent ?? '0') || 0;
  const num = input.dppNumerator ?? 1;
  const den = input.dppDenominator ?? 1;

  const subtotal = round2(qty * price);
  const discount = round2((subtotal * discPct) / 100);
  const net = Math.max(0, round2(subtotal - discount));
  const dpp = taxPct > 0 && den > 0 ? round2((net * num) / den) : 0;
  const tax = taxPct > 0 ? round2((dpp * taxPct) / 100) : 0;
  const total = round2(net + tax);
  return { subtotal, discount, dpp, tax, total };
}

export function sumLinesPreview(lines: readonly LinePreviewInput[]): LinesSummaryPreview {
  let subtotal = 0;
  let discount = 0;
  let dpp = 0;
  let tax = 0;
  for (const line of lines) {
    const r = calcLinePreview(line);
    subtotal = round2(subtotal + r.subtotal);
    discount = round2(discount + r.discount);
    dpp = round2(dpp + r.dpp);
    tax = round2(tax + r.tax);
  }
  const grandTotal = round2(subtotal - discount + tax);
  return { subtotal, discount, dpp, tax, grandTotal };
}
