import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsEnum, IsOptional, IsString, IsUUID, MaxLength, ValidateNested } from 'class-validator';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { IsDateOnly } from '../../../../common/validation/date-only';
import { IsPositiveQty } from '../../../../common/validation/decimal';
import { TransferStatus } from '../../../../generated/prisma/enums';

export class StockTransferLineDto {
  @IsUUID() productId: string;
  @IsUUID() uomId: string;
  @IsPositiveQty() qty: string;
}

export class CreateStockTransferDto {
  @IsUUID() fromWarehouseId: string;
  @IsUUID() toWarehouseId: string;
  @IsDateOnly() date: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => StockTransferLineDto)
  lines: StockTransferLineDto[];
}

export class UpdateStockTransferDto {
  @IsOptional() @IsUUID() fromWarehouseId?: string;
  @IsOptional() @IsUUID() toWarehouseId?: string;
  @IsOptional() @IsDateOnly() date?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => StockTransferLineDto)
  lines?: StockTransferLineDto[];
}

export class ListStockTransfersQuery extends PaginationQueryDto {
  @IsOptional() @IsEnum(TransferStatus) status?: TransferStatus;
  @IsOptional() @IsUUID() warehouseId?: string;
  @IsOptional() @IsDateOnly() from?: string;
  @IsOptional() @IsDateOnly() to?: string;
}
