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
