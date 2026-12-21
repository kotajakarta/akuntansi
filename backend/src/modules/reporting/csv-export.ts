export type CsvValue = string | number | boolean | null | undefined;

const FORMULA_PREFIX = /^[=+\-@\t\r]/;
const PURE_NUMBER = /^-?\d+(\.\d+)?$/;

/**
 * Mengamankan cell CSV dari CSV Formula Injection dan melakukan quote RFC 4180.
 * Angka murni (termasuk negatif) dibiarkan agar terbaca numerik di Excel/Calc.
 */
export function escapeCsvCell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);

  let str = value;
  const isFormulaRisk = FORMULA_PREFIX.test(str) && !PURE_NUMBER.test(str);
  if (isFormulaRisk) {
    str = `'${str}`;
  }

  if (isFormulaRisk || /[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/** Menghasilkan string CSV dengan UTF-8 BOM dan pemisah CRLF untuk kompatibilitas Excel. */
export function toCsv(headers: readonly string[], rows: readonly (readonly CsvValue[])[]): string {
  const lines = [headers.map((h) => escapeCsvCell(h)).join(',')];
  for (const row of rows) {
    lines.push(row.map((cell) => escapeCsvCell(cell)).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
