export type UomSeed = { code: string; name: string };

export const UOM_TEMPLATE: readonly UomSeed[] = [
  { code: 'PCS', name: 'Pieces' },
  { code: 'DUS', name: 'Dus' },
  { code: 'LUSIN', name: 'Lusin' },
  { code: 'PAK', name: 'Pak' },
  { code: 'KG', name: 'Kilogram' },
  { code: 'GRAM', name: 'Gram' },
  { code: 'LITER', name: 'Liter' },
  { code: 'METER', name: 'Meter' },
  { code: 'UNIT', name: 'Unit' },
  { code: 'SET', name: 'Set' },
];
