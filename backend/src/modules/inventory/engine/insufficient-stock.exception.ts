import { UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';

export type Shortage = { available: Prisma.Decimal; requested: Prisma.Decimal };

/** 422 "Stok tidak cukup" dengan rincian per SKU dalam format FieldError. */
export class InsufficientStockException extends UnprocessableEntityException {
  constructor(
    readonly shortage: Shortage,
    readonly sku: string = 'stok',
    readonly warehouseCode: string = '-',
  ) {
    super({
      message: 'Stok tidak cukup',
      errors: [
        {
          field: sku,
          messages: [`${warehouseCode}: tersedia ${shortage.available.toString()}, diminta ${shortage.requested.toString()}`],
        },
      ],
    });
  }

  withContext(sku: string, warehouseCode: string): InsufficientStockException {
    return new InsufficientStockException(this.shortage, sku, warehouseCode);
  }
}
