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

export class DeliveryOrderLineDto {
  @IsUUID() salesOrderLineId: string;
  @IsPositiveQty() qty: string;
}

export class CreateDeliveryOrderDto {
  @IsUUID() salesOrderId: string;
  @IsDateOnly() date: string;
  @IsOptional() @IsString() @MaxLength(500) shippingAddress?: string;
  @IsOptional() @IsString() @MaxLength(20) vehicleNo?: string;
  @IsOptional() @IsString() @MaxLength(100) driverName?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => DeliveryOrderLineDto)
  lines: DeliveryOrderLineDto[];
}

export class UpdateDeliveryOrderDto {
  @IsOptional() @IsDateOnly() date?: string;
  @IsOptional() @IsString() @MaxLength(500) shippingAddress?: string | null;
  @IsOptional() @IsString() @MaxLength(20) vehicleNo?: string | null;
  @IsOptional() @IsString() @MaxLength(100) driverName?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string | null;
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => DeliveryOrderLineDto)
  lines?: DeliveryOrderLineDto[];
}

export class ListDeliveryOrdersQuery extends PaginationQueryDto {
  @IsOptional() @IsUUID() salesOrderId?: string;
  @IsOptional() @IsEnum(PostingStatus) status?: PostingStatus;
  @IsOptional() @IsDateOnly() from?: string;
  @IsOptional() @IsDateOnly() to?: string;
}
