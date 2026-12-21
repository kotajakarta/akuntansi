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
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { IsDateOnly } from '../../../../common/validation/date-only';
import { IsPositiveQty } from '../../../../common/validation/decimal';
import { PostingStatus, ReturnCondition } from '../../../../generated/prisma/enums';

export class SalesReturnLineDto {
  @IsUUID() salesInvoiceLineId: string;
  @IsPositiveQty() qty: string;
  @IsEnum(ReturnCondition) condition: ReturnCondition;
  @IsOptional() @IsUUID() warehouseId?: string;
}

export class CreateSalesReturnDto {
  @IsUUID() salesInvoiceId: string;
  @IsDateOnly() date: string;
  @IsString() @MinLength(1) @MaxLength(500) reason: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SalesReturnLineDto)
  lines: SalesReturnLineDto[];
}

export class UpdateSalesReturnDto {
  @IsOptional() @IsDateOnly() date?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(500) reason?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string | null;
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SalesReturnLineDto)
  lines?: SalesReturnLineDto[];
}

export class ListSalesReturnsQuery extends PaginationQueryDto {
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsUUID() salesInvoiceId?: string;
  @IsOptional() @IsEnum(PostingStatus) status?: PostingStatus;
  @IsOptional() @IsDateOnly() from?: string;
  @IsOptional() @IsDateOnly() to?: string;
}
