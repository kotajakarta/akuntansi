export type TaxRateSeed = {
  code: string;
  name: string;
  /** String agar presisi Decimal terjaga. */
  ratePercent: string;
  dppNumerator: number;
  dppDenominator: number;
  validFrom: string;
  validTo: string | null;
  isActive: boolean;
  isDefault: boolean;
};

export const TAX_RATE_TEMPLATE: readonly TaxRateSeed[] = [
  {
    code: 'PPN12_DPP1112',
    name: 'PPN 12% DPP Nilai Lain 11/12 (PMK 131/2024)',
    ratePercent: '12',
    dppNumerator: 11,
    dppDenominator: 12,
    validFrom: '2025-01-01',
    validTo: null,
    isActive: true,
    isDefault: true,
  },
  {
    code: 'PPN12_PENUH',
    name: 'PPN 12% (barang mewah)',
    ratePercent: '12',
    dppNumerator: 1,
    dppDenominator: 1,
    validFrom: '2025-01-01',
    validTo: null,
    isActive: true,
    isDefault: false,
  },
  {
    code: 'PPN11',
    name: 'PPN 11%',
    ratePercent: '11',
    dppNumerator: 1,
    dppDenominator: 1,
    validFrom: '2022-04-01',
    validTo: '2024-12-31',
    isActive: false,
    isDefault: false,
  },
];
