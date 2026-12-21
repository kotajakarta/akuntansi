import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { IsDateOnly } from '../../../../common/validation/date-only';
import { IsQty, IsUnitPrice } from '../../../../common/validation/decimal';
import { ApprovalStatus } from '../../../../generated/prisma/enums';
import { Trim } from '../../../master-data/shared';

export class StockAdjustmentLineDto {
  @IsUUID() productId: string;
  @IsQty() countedQty: string;
  /** HPP untuk selisih positif; default avgCost produk saat dokumen dibuat. */
  @IsOptional() @IsUnitPrice() unitCost?: string;
}

export class CreateStockAdjustmentDto {
  @IsUUID() warehouseId: string;
  @IsDateOnly() date: string;
  @Trim() @IsString() @Length(1, 500) reason: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => StockAdjustmentLineDto)
  lines: StockAdjustmentLineDto[];
}

export class UpdateStockAdjustmentDto {
  @IsOptional() @IsUUID() warehouseId?: string;
  @IsOptional() @IsDateOnly() date?: string;
  @IsOptional() @Trim() @IsString() @Length(1, 500) reason?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => StockAdjustmentLineDto)
  lines?: StockAdjustmentLineDto[];
}

export class RejectDto {
  @IsOptional() @Trim() @IsString() @MaxLength(500) reason?: string;
}

export class ListStockAdjustmentsQuery extends PaginationQueryDto {
  @IsOptional() @IsEnum(ApprovalStatus) status?: ApprovalStatus;
  @IsOptional() @IsUUID() warehouseId?: string;
  @IsOptional() @IsDateOnly() from?: string;
  @IsOptional() @IsDateOnly() to?: string;
}
