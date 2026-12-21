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
import { SalesOrderStatus } from '../../../../generated/prisma/enums';
import { DISCOUNT_PERCENT_PATTERN } from '../../../purchasing/purchase-orders/dto/purchase-order.dto';

export class SalesOrderLineDto {
  @IsUUID() productId: string;
  @IsUUID() uomId: string;
  @IsPositiveQty() qty: string;
  @IsOptional() @IsUnitPrice() unitPrice?: string;
  @IsOptional()
  @IsString()
  @Matches(DISCOUNT_PERCENT_PATTERN, { message: 'discountPercent harus antara 0 sampai 100 (maks 2 desimal)' })
  discountPercent?: string;
  @IsOptional() @IsUUID() taxRateId?: string | null;
}

export class CreateSalesOrderDto {
  @IsUUID() customerId: string;
  @IsUUID() warehouseId: string;
  @IsDateOnly() date: string;
  @IsOptional() @IsInt() @Min(0) @Max(365) paymentTermDays?: number;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SalesOrderLineDto)
  lines: SalesOrderLineDto[];
}

export class UpdateSalesOrderDto {
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsUUID() warehouseId?: string;
  @IsOptional() @IsDateOnly() date?: string;
  @IsOptional() @IsInt() @Min(0) @Max(365) paymentTermDays?: number;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string | null;
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SalesOrderLineDto)
  lines?: SalesOrderLineDto[];
}

export class CancelSalesOrderDto {
  @IsString() @MinLength(1) @MaxLength(500) reason: string;
}

export class ListSalesOrdersQuery extends PaginationQueryDto {
  @IsOptional() @IsEnum(SalesOrderStatus) status?: SalesOrderStatus;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsUUID() warehouseId?: string;
  @IsOptional() @IsDateOnly() from?: string;
  @IsOptional() @IsDateOnly() to?: string;
}
