const SATUAN = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas'];

function spellInt(n: number): string {
  if (n < 12) return SATUAN[n] ?? '';
  if (n < 20) return `${SATUAN[n - 10]} Belas`;
  if (n < 100) {
    const puluh = Math.floor(n / 10);
    const sisa = n % 10;
    return sisa > 0 ? `${SATUAN[puluh]} Puluh ${spellInt(sisa)}` : `${SATUAN[puluh]} Puluh`;
  }
  if (n < 200) {
    const sisa = n - 100;
    return sisa > 0 ? `Seratus ${spellInt(sisa)}` : 'Seratus';
  }
  if (n < 1000) {
    const ratus = Math.floor(n / 100);
    const sisa = n % 100;
    return sisa > 0 ? `${SATUAN[ratus]} Ratus ${spellInt(sisa)}` : `${SATUAN[ratus]} Ratus`;
  }
  if (n < 2000) {
    const sisa = n - 1000;
    return sisa > 0 ? `Seribu ${spellInt(sisa)}` : 'Seribu';
  }
  if (n < 1_000_000) {
    const ribu = Math.floor(n / 1000);
    const sisa = n % 1000;
    return sisa > 0 ? `${spellInt(ribu)} Ribu ${spellInt(sisa)}` : `${spellInt(ribu)} Ribu`;
  }
  if (n < 1_000_000_000) {
    const juta = Math.floor(n / 1_000_000);
    const sisa = n % 1_000_000;
    return sisa > 0 ? `${spellInt(juta)} Juta ${spellInt(sisa)}` : `${spellInt(juta)} Juta`;
  }
  if (n < 1_000_000_000_000) {
    const miliar = Math.floor(n / 1_000_000_000);
    const sisa = n % 1_000_000_000;
    return sisa > 0 ? `${spellInt(miliar)} Miliar ${spellInt(sisa)}` : `${spellInt(miliar)} Miliar`;
  }
  const triliun = Math.floor(n / 1_000_000_000_000);
  const sisa = n % 1_000_000_000_000;
  return sisa > 0 ? `${spellInt(triliun)} Triliun ${spellInt(sisa)}` : `${spellInt(triliun)} Triliun`;
}

/** Mengubah angka nominal ke kalimat Terbilang Rupiah untuk dokumen cetak/invoice. */
export function terbilangRupiah(value: string | number): string {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return '-';
  const rounded = Math.round(num * 100) / 100;
  const whole = Math.floor(rounded);
  const sen = Math.round((rounded - whole) * 100);
  const wholeText = whole === 0 ? 'Nol' : spellInt(whole);
  return sen > 0 ? `${wholeText} Rupiah ${spellInt(sen)} Sen` : `${wholeText} Rupiah`;
}

const EN_ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const EN_TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function spellEn(n: number): string {
  if (n < 20) return EN_ONES[n] ?? '';
  if (n < 100) return `${EN_TENS[Math.floor(n / 10)] ?? ''}${n % 10 ? ` ${EN_ONES[n % 10] ?? ''}` : ''}`;
  if (n < 1_000) return `${EN_ONES[Math.floor(n / 100)] ?? ''} Hundred${n % 100 ? ` ${spellEn(n % 100)}` : ''}`;
  if (n < 1_000_000) return `${spellEn(Math.floor(n / 1_000))} Thousand${n % 1_000 ? ` ${spellEn(n % 1_000)}` : ''}`;
  if (n < 1_000_000_000) return `${spellEn(Math.floor(n / 1_000_000))} Million${n % 1_000_000 ? ` ${spellEn(n % 1_000_000)}` : ''}`;
  if (n < 1_000_000_000_000) {
    return `${spellEn(Math.floor(n / 1_000_000_000))} Billion${n % 1_000_000_000 ? ` ${spellEn(n % 1_000_000_000)}` : ''}`;
  }
  return `${spellEn(Math.floor(n / 1_000_000_000_000))} Trillion${n % 1_000_000_000_000 ? ` ${spellEn(n % 1_000_000_000_000)}` : ''}`;
}

export function terbilangRupiahEn(value: string | number): string {
  const num = Math.round(typeof value === 'number' ? value : Number(value));
  if (!Number.isFinite(num) || num < 0) return '-';
  if (num === 0) return 'Zero Indonesian Rupiah';
  const words = spellEn(num).replace(/\s+/g, ' ').trim();
  return `${words} Indonesian Rupiah`;
}

export function terbilangRupiahLocalized(value: string | number, locale: 'id' | 'en'): string {
  return locale === 'en' ? terbilangRupiahEn(value) : terbilangRupiah(value);
}
