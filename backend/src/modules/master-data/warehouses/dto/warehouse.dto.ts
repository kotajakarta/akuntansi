import { PartialType } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { WarehouseType } from '../../../../generated/prisma/enums';
import { MASTER_CODE_MESSAGE, MASTER_CODE_PATTERN, QueryBoolean, Trim, TrimUpper } from '../../shared';

export class CreateWarehouseDto {
  @TrimUpper() @IsString() @Matches(MASTER_CODE_PATTERN, { message: MASTER_CODE_MESSAGE }) code: string;
  @Trim() @IsString() @Length(1, 100) name: string;
  @IsOptional() @IsEnum(WarehouseType) type?: WarehouseType;
  @IsOptional() @Trim() @IsString() @MaxLength(500) address?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateWarehouseDto extends PartialType(CreateWarehouseDto) {}

export class ListWarehousesQuery extends PaginationQueryDto {
  @IsOptional() @IsIn(['code', 'name', 'createdAt']) sortBy: 'code' | 'name' | 'createdAt' = 'code';
  @IsOptional() @IsIn(['asc', 'desc']) override sortOrder: 'asc' | 'desc' = 'asc';
  @IsOptional() @QueryBoolean() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsEnum(WarehouseType) type?: WarehouseType;
}
