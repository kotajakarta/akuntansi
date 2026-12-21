import type { Prisma } from '../../../generated/prisma/client';

const CODE_NAME = { select: { id: true, code: true, name: true } } as const;

export const PRODUCT_VIEW_INCLUDE = {
  category: CODE_NAME,
  baseUom: CODE_NAME,
  uoms: { include: { uom: CODE_NAME }, orderBy: { conversionFactor: 'asc' } },
} as const satisfies Prisma.ProductInclude;

export type ProductView = Prisma.ProductGetPayload<{ include: typeof PRODUCT_VIEW_INCLUDE }>;

export type BarcodeLookup = {
  product: ProductView;
  uom: { id: string; code: string; name: string };
  conversionFactor: Prisma.Decimal;
};
