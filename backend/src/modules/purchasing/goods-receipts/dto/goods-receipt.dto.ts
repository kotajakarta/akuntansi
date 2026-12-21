import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { IsDateOnly } from '../../../../common/validation/date-only';
import { IsPositiveQty } from '../../../../common/validation/decimal';
import { PostingStatus } from '../../../../generated/prisma/enums';

export class GoodsReceiptLineDto {
  @IsUUID() purchaseOrderLineId: string;
  @IsPositiveQty() qty: string;
}

export class CreateGoodsReceiptDto {
  @IsUUID() purchaseOrderId: string;
  @IsDateOnly() date: string;
  @IsOptional() @IsUUID() warehouseId?: string;
  @IsOptional() @IsString() @MaxLength(100) supplierDeliveryNo?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => GoodsReceiptLineDto)
  lines: GoodsReceiptLineDto[];
}

export class UpdateGoodsReceiptDto {
  @IsOptional() @IsDateOnly() date?: string;
  @IsOptional() @IsUUID() warehouseId?: string;
  @IsOptional() @IsString() @MaxLength(100) supplierDeliveryNo?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string | null;
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => GoodsReceiptLineDto)
  lines?: GoodsReceiptLineDto[];
}

export class ListGoodsReceiptsQuery extends PaginationQueryDto {
  @IsOptional() @IsUUID() purchaseOrderId?: string;
  @IsOptional() @IsEnum(PostingStatus) status?: PostingStatus;
  @IsOptional() @IsDateOnly() from?: string;
  @IsOptional() @IsDateOnly() to?: string;
}
