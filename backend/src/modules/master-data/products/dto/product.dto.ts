import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { IsPositiveQty, IsQty, IsUnitPrice } from '../../../../common/validation/decimal';
import { QueryBoolean, Trim } from '../../shared';

const SKU_PATTERN = /^[A-Za-z0-9._-]{1,50}$/;
const BARCODE_PATTERN = /^[0-9A-Za-z-]{1,50}$/;

export class ProductUomInputDto {
  @IsUUID() uomId: string;
  @IsPositiveQty() conversionFactor: string;
  @IsOptional() @Trim() @Matches(BARCODE_PATTERN, { message: 'barcode hanya huruf, angka, strip (maks 50)' }) barcode?: string;
  @IsOptional() @IsBoolean() isDefaultPurchase?: boolean;
  @IsOptional() @IsBoolean() isDefaultSales?: boolean;
}

/** Faktor konversi tidak bisa diubah setelah dibuat. */
export class UpdateProductUomDto {
  @IsOptional() @ValidateIf((_o, v) => v !== null) @Trim() @Matches(BARCODE_PATTERN, { message: 'barcode hanya huruf, angka, strip (maks 50)' })
  barcode?: string | null;
  @IsOptional() @IsBoolean() isDefaultPurchase?: boolean;
  @IsOptional() @IsBoolean() isDefaultSales?: boolean;
}

/** avgCost tidak pernah diterima dari API: hanya dihitung StockEngine. */
export class CreateProductDto {
  @Trim() @IsString() @Matches(SKU_PATTERN, { message: 'SKU hanya huruf, angka, titik, strip, garis bawah (maks 50)' }) sku: string;
  @IsOptional() @Trim() @Matches(BARCODE_PATTERN, { message: 'barcode hanya huruf, angka, strip (maks 50)' }) barcode?: string;
  @Trim() @IsString() @Length(1, 200) name: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @IsUUID() categoryId?: string;
  @IsUUID() baseUomId: string;
  @IsOptional() @IsUnitPrice() sellPrice?: string;
  @IsOptional() @IsQty() minStock?: string;
  @IsOptional() @IsBoolean() taxable?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => ProductUomInputDto) uoms?: ProductUomInputDto[];
}

/** baseUomId tidak bisa diganti setelah produk dibuat. */
export class UpdateProductDto {
  @IsOptional() @Trim() @IsString() @Matches(SKU_PATTERN, { message: 'SKU hanya huruf, angka, titik, strip, garis bawah (maks 50)' }) sku?: string;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @Trim() @Matches(BARCODE_PATTERN, { message: 'barcode hanya huruf, angka, strip (maks 50)' })
  barcode?: string | null;
  @IsOptional() @Trim() @IsString() @Length(1, 200) name?: string;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsString() @MaxLength(1000) description?: string | null;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() categoryId?: string | null;
  @IsOptional() @IsUnitPrice() sellPrice?: string;
  @IsOptional() @IsQty() minStock?: string;
  @IsOptional() @IsBoolean() taxable?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ListProductsQuery extends PaginationQueryDto {
  @IsOptional() @IsIn(['sku', 'name', 'createdAt']) sortBy: 'sku' | 'name' | 'createdAt' = 'sku';
  @IsOptional() @IsIn(['asc', 'desc']) override sortOrder: 'asc' | 'desc' = 'asc';
  @IsOptional() @IsUUID() categoryId?: string;
  @IsOptional() @QueryBoolean() @IsBoolean() isActive?: boolean;
}
