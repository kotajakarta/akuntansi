/** Periode YYYYMM dari sebuah waktu, dihitung dalam zona waktu perusahaan. */
export function periodOf(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit' }).formatToParts(date);
  const year = parts.find((part) => part.type === 'year')?.value;
  const month = parts.find((part) => part.type === 'month')?.value;
  if (!year || !month) throw new Error(`Tidak bisa menghitung periode untuk zona ${timeZone}`);
  return `${year}${month}`;
}

export function formatDocumentNumber(prefix: string, period: string, sequence: number, padding: number): string {
  return `${prefix}-${period}-${String(sequence).padStart(padding, '0')}`;
}
