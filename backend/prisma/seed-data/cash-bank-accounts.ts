export type CashBankSeed = {
  readonly code: string;
  readonly name: string;
  readonly accountCode: string;
};

/** Akun kas/bank bawaan terhubung ke COA Kas (1-1100) dan Bank (1-1200). */
export const CASH_BANK_TEMPLATE: readonly CashBankSeed[] = [
  { code: 'KAS', name: 'Kas', accountCode: '1-1100' },
  { code: 'BANK', name: 'Bank', accountCode: '1-1200' },
];
