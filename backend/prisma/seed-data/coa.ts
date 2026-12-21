import type { AccountType, NormalBalance } from '../../src/generated/prisma/enums';

export type CoaSeed = {
  code: string;
  name: string;
  type: AccountType;
  normalBalance: NormalBalance;
  parentCode: string | null;
  isPostable: boolean;
};

function header(code: string, name: string, type: AccountType, normalBalance: NormalBalance, parentCode: string | null = null): CoaSeed {
  return { code, name, type, normalBalance, parentCode, isPostable: false };
}

function postable(code: string, name: string, type: AccountType, normalBalance: NormalBalance, parentCode: string): CoaSeed {
  return { code, name, type, normalBalance, parentCode, isPostable: true };
}

/** Template Bagan Akun perusahaan dagang Indonesia. Pembeli boleh mengubah/menambah. */
export const COA_TEMPLATE: readonly CoaSeed[] = [
  header('1-0000', 'Aset', 'ASSET', 'DEBIT'),
  header('1-1000', 'Aset Lancar', 'ASSET', 'DEBIT', '1-0000'),
  postable('1-1100', 'Kas', 'ASSET', 'DEBIT', '1-1000'),
  postable('1-1200', 'Bank', 'ASSET', 'DEBIT', '1-1000'),
  postable('1-1300', 'Piutang Usaha', 'ASSET', 'DEBIT', '1-1000'),
  postable('1-1400', 'Persediaan Barang Dagang', 'ASSET', 'DEBIT', '1-1000'),
  postable('1-1500', 'PPN Masukan', 'ASSET', 'DEBIT', '1-1000'),
  postable('1-1600', 'Uang Muka Pembelian', 'ASSET', 'DEBIT', '1-1000'),

  header('2-0000', 'Liabilitas', 'LIABILITY', 'CREDIT'),
  header('2-1000', 'Liabilitas Jangka Pendek', 'LIABILITY', 'CREDIT', '2-0000'),
  postable('2-1100', 'Hutang Usaha', 'LIABILITY', 'CREDIT', '2-1000'),
  postable('2-1200', 'Barang Diterima Belum Ditagih', 'LIABILITY', 'CREDIT', '2-1000'),
  postable('2-1300', 'PPN Keluaran', 'LIABILITY', 'CREDIT', '2-1000'),
  postable('2-1400', 'Uang Muka Penjualan', 'LIABILITY', 'CREDIT', '2-1000'),

  header('3-0000', 'Ekuitas', 'EQUITY', 'CREDIT'),
  postable('3-1000', 'Modal Disetor', 'EQUITY', 'CREDIT', '3-0000'),
  postable('3-2000', 'Laba Ditahan', 'EQUITY', 'CREDIT', '3-0000'),

  header('4-0000', 'Pendapatan', 'REVENUE', 'CREDIT'),
  postable('4-1000', 'Penjualan', 'REVENUE', 'CREDIT', '4-0000'),
  postable('4-2000', 'Retur Penjualan', 'REVENUE', 'DEBIT', '4-0000'),
  postable('4-3000', 'Potongan Penjualan', 'REVENUE', 'DEBIT', '4-0000'),

  header('5-0000', 'Beban Pokok', 'EXPENSE', 'DEBIT'),
  postable('5-1000', 'Harga Pokok Penjualan', 'EXPENSE', 'DEBIT', '5-0000'),
  postable('5-2000', 'Selisih Persediaan', 'EXPENSE', 'DEBIT', '5-0000'),

  header('6-0000', 'Beban Operasional', 'EXPENSE', 'DEBIT'),
  postable('6-1100', 'Beban Gaji', 'EXPENSE', 'DEBIT', '6-0000'),
  postable('6-1200', 'Beban Sewa', 'EXPENSE', 'DEBIT', '6-0000'),
  postable('6-1300', 'Beban Listrik, Air & Telepon', 'EXPENSE', 'DEBIT', '6-0000'),
  postable('6-1400', 'Beban Pengiriman', 'EXPENSE', 'DEBIT', '6-0000'),
  postable('6-1500', 'Beban Administrasi Bank', 'EXPENSE', 'DEBIT', '6-0000'),
  postable('6-1900', 'Beban Umum Lainnya', 'EXPENSE', 'DEBIT', '6-0000'),

  header('7-0000', 'Pendapatan & Beban Lain', 'EXPENSE', 'DEBIT'),
  postable('7-1000', 'Selisih Pembulatan', 'EXPENSE', 'DEBIT', '7-0000'),
];
