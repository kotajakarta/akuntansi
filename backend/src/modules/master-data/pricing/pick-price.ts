import type { Prisma } from '../../../generated/prisma/client';

/** Item daftar harga dengan minQty terbesar yang masih ≤ qty; null bila tidak ada. */
export function pickPriceListItem<T extends { minQty: Prisma.Decimal }>(items: readonly T[], qty: Prisma.Decimal): T | null {
  let best: T | null = null;
  for (const item of items) {
    if (item.minQty.lte(qty) && (best === null || item.minQty.gt(best.minQty))) best = item;
  }
  return best;
}
