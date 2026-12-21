import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { IsDateOnly } from '../../../../common/validation/date-only';
import { IsPositiveQty, IsUnitPrice } from '../../../../common/validation/decimal';
import { PurchaseOrderStatus } from '../../../../generated/prisma/enums';

export const DISCOUNT_PERCENT_PATTERN = /^(?:100(?:\.0{1,2})?|\d{1,2}(?:\.\d{1,2})?)$/;

export class PurchaseOrderLineDto {
  @IsUUID() productId: string;
  @IsUUID() uomId: string;
  @IsPositiveQty() qty: string;
  @IsUnitPrice() unitPrice: string;
  @IsOptional()
  @IsString()
  @Matches(DISCOUNT_PERCENT_PATTERN, { message: 'discountPercent harus antara 0 sampai 100 (maks 2 desimal)' })
  discountPercent?: string;
  @IsOptional() @IsUUID() taxRateId?: string | null;
}

export class CreatePurchaseOrderDto {
  @IsUUID() supplierId: string;
  @IsUUID() warehouseId: string;
  @IsDateOnly() date: string;
  @IsOptional() @IsDateOnly() expectedDate?: string;
  @IsOptional() @IsInt() @Min(0) @Max(365) paymentTermDays?: number;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderLineDto)
  lines: PurchaseOrderLineDto[];
}

export class UpdatePurchaseOrderDto {
  @IsOptional() @IsUUID() supplierId?: string;
  @IsOptional() @IsUUID() warehouseId?: string;
  @IsOptional() @IsDateOnly() date?: string;
  @IsOptional() @IsDateOnly() expectedDate?: string | null;
  @IsOptional() @IsInt() @Min(0) @Max(365) paymentTermDays?: number;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string | null;
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PurchaseOrderLineDto)
  lines?: PurchaseOrderLineDto[];
}

export class RejectPurchaseOrderDto {
  @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class CancelPurchaseOrderDto {
  @IsString() @MinLength(1) @MaxLength(500) reason: string;
}

export class ListPurchaseOrdersQuery extends PaginationQueryDto {
  @IsOptional() @IsEnum(PurchaseOrderStatus) status?: PurchaseOrderStatus;
  @IsOptional() @IsUUID() supplierId?: string;
  @IsOptional() @IsUUID() warehouseId?: string;
  @IsOptional() @IsDateOnly() from?: string;
  @IsOptional() @IsDateOnly() to?: string;
}
