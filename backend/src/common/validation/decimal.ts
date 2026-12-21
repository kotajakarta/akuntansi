import { applyDecorators } from '@nestjs/common';
import { IsString, Matches, ValidateBy, type ValidationOptions } from 'class-validator';
import { Prisma } from '../../generated/prisma/client';

const HALF_UP = Prisma.Decimal.ROUND_HALF_UP;

export function toDecimal(value: string | number | Prisma.Decimal): Prisma.Decimal {
  return new Prisma.Decimal(value);
}

/** Kuantitas: 4 desimal. */
export function roundQty(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(4, HALF_UP);
}

/** Harga satuan / HPP: 4 desimal. */
export function roundCost(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(4, HALF_UP);
}

/** Nilai uang: 2 desimal. */
export function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, HALF_UP);
}

const QTY_PATTERN = /^\d{1,14}(\.\d{1,4})?$/;
const UNIT_PRICE_PATTERN = /^\d{1,15}(\.\d{1,4})?$/;
const MONEY_PATTERN = /^\d{1,16}(\.\d{1,2})?$/;

function decimalString(pattern: RegExp, decimals: number, options?: ValidationOptions): PropertyDecorator {
  const message = `$property harus angka ≥ 0 dengan maksimal ${decimals} desimal`;
  return applyDecorators(IsString({ ...options, message }), Matches(pattern, { ...options, message }));
}

/** String kuantitas ≥ 0, maksimal 4 desimal (mis. "12.5"). */
export function IsQty(options?: ValidationOptions): PropertyDecorator {
  return decimalString(QTY_PATTERN, 4, options);
}

/** String kuantitas > 0, maksimal 4 desimal. */
export function IsPositiveQty(options?: ValidationOptions): PropertyDecorator {
  return applyDecorators(
    decimalString(QTY_PATTERN, 4, options),
    ValidateBy(
      {
        name: 'isPositiveQty',
        validator: {
          validate: (value: unknown): boolean =>
            typeof value === 'string' && QTY_PATTERN.test(value) && new Prisma.Decimal(value).gt(0),
          defaultMessage: (): string => '$property harus lebih dari 0',
        },
      },
      options,
    ),
  );
}

/** String harga satuan ≥ 0, maksimal 4 desimal. */
export function IsUnitPrice(options?: ValidationOptions): PropertyDecorator {
  return decimalString(UNIT_PRICE_PATTERN, 4, options);
}

/** String nilai uang ≥ 0, maksimal 2 desimal. */
export function IsMoney(options?: ValidationOptions): PropertyDecorator {
  return decimalString(MONEY_PATTERN, 2, options);
}
