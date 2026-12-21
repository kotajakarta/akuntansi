import { PartialType } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, IsUUID, Length, Matches, ValidateIf } from 'class-validator';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { IsDateOnly } from '../../../../common/validation/date-only';
import { IsPositiveQty, IsUnitPrice } from '../../../../common/validation/decimal';
import { MASTER_CODE_MESSAGE, MASTER_CODE_PATTERN, QueryBoolean, Trim, TrimUpper } from '../../shared';

export class CreatePriceListDto {
  @TrimUpper() @IsString() @Matches(MASTER_CODE_PATTERN, { message: MASTER_CODE_MESSAGE }) code: string;
  @Trim() @IsString() @Length(1, 100) name: string;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsDateOnly() validFrom?: string | null;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsDateOnly() validTo?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdatePriceListDto extends PartialType(CreatePriceListDto) {}

export class ListPriceListsQuery extends PaginationQueryDto {
  @IsOptional() @IsIn(['code', 'name', 'createdAt']) sortBy: 'code' | 'name' | 'createdAt' = 'code';
  @IsOptional() @IsIn(['asc', 'desc']) override sortOrder: 'asc' | 'desc' = 'asc';
  @IsOptional() @QueryBoolean() @IsBoolean() isActive?: boolean;
}

export class UpsertPriceListItemDto {
  @IsUUID() productId: string;
  @IsUUID() uomId: string;
  @IsOptional() @IsPositiveQty() minQty?: string;
  @IsUnitPrice() price: string;
}

export class ListPriceListItemsQuery extends PaginationQueryDto {
  @IsOptional() @IsUUID() productId?: string;
}

export class ResolvePriceQuery {
  @IsOptional() @IsUUID() customerId?: string;
  @IsUUID() productId: string;
  @IsUUID() uomId: string;
  @IsPositiveQty() qty: string;
  @IsOptional() @IsDateOnly() date?: string;
}
