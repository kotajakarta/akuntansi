import { escapeCsvCell, toCsv } from '../../src/modules/reporting/csv-export';

describe('csv-export', () => {
  it('mengamankan formula injection (=, +, -, @, tab, CR) dengan awalan kutip tunggal', () => {
    expect(escapeCsvCell('=SUM(A1:A10)')).toBe('"\'=SUM(A1:A10)"');
    expect(escapeCsvCell('+1+2')).toBe('"\'+1+2"');
    expect(escapeCsvCell('-cmd')).toBe('"\'-cmd"');
    expect(escapeCsvCell('@evil')).toBe('"\'@evil"');
    // Angka negatif murni tidak di-prefix agar tetap terbaca angka di Excel
    expect(escapeCsvCell(-1250.5)).toBe('-1250.5');
    expect(escapeCsvCell('1250.50')).toBe('1250.50');
  });

  it('meng-escape koma, tanda kutip ganda, dan baris baru sesuai RFC 4180', () => {
    expect(escapeCsvCell('PT "Maju", Tbk')).toBe('"PT ""Maju"", Tbk"');
    expect(escapeCsvCell('Baris 1\nBaris 2')).toBe('"Baris 1\nBaris 2"');
    expect(escapeCsvCell(null)).toBe('');
  });

  it('toCsv menambahkan UTF-8 BOM dan memisahkan baris dengan CRLF', () => {
    const csv = toCsv(['Kode', 'Nama'], [['P-1', 'Kertas, A4']]);
    expect(csv.startsWith('\uFEFFKode,Nama\r\n')).toBe(true);
    expect(csv).toBe('\uFEFFKode,Nama\r\nP-1,"Kertas, A4"\r\n');
  });
});
