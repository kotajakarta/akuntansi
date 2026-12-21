import { Injectable } from '@nestjs/common';
import { roundCost } from '../../../common/validation/decimal';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { ProductsService } from '../products/products.service';
import { pickPriceListItem } from './pick-price';

export type ResolvedPrice = {
  unitPrice: Prisma.Decimal;
  source: 'PRICE_LIST' | 'BASE_PRICE';
  priceListId: string | null;
  conversionFactor: Prisma.Decimal;
};

export type ResolvePriceInput = {
  customerId?: string;
  productId: string;
  uomId: string;
  qty: Prisma.Decimal;
  /** Tanggal dokumen (00:00 UTC, kolom @db.Date). */
  date: Date;
};

@Injectable()
export class PricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
  ) {}

  /**
   * Urutan: daftar harga customer (aktif, berlaku pada tanggal, minQty terbesar ≤ qty)
   * → harga dasar produk × faktor konversi.
   */
  async resolve(input: ResolvePriceInput, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<ResolvedPrice> {
    const { conversionFactor, product } = await this.products.resolveUom(db, input.productId, input.uomId);
    if (input.customerId) {
      const customer = await db.customer.findFirst({
        where: { id: input.customerId, deletedAt: null },
        select: { priceListId: true },
      });
      if (customer?.priceListId) {
        const items = await db.priceListItem.findMany({
          where: {
            productId: input.productId,
            uomId: input.uomId,
            priceList: {
              id: customer.priceListId,
              deletedAt: null,
              isActive: true,
              AND: [
                { OR: [{ validFrom: null }, { validFrom: { lte: input.date } }] },
                { OR: [{ validTo: null }, { validTo: { gte: input.date } }] },
              ],
            },
          },
        });
        const item = pickPriceListItem(items, input.qty);
        if (item) return { unitPrice: item.price, source: 'PRICE_LIST', priceListId: item.priceListId, conversionFactor };
      }
    }
    return {
      unitPrice: roundCost(product.sellPrice.mul(conversionFactor)),
      source: 'BASE_PRICE',
      priceListId: null,
      conversionFactor,
    };
  }
}
