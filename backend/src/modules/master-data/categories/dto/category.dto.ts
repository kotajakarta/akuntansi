import { PartialType } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, IsUUID, Length, Matches, ValidateIf } from 'class-validator';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { MASTER_CODE_MESSAGE, MASTER_CODE_PATTERN, QueryBoolean, Trim, TrimUpper } from '../../shared';

export class CreateCategoryDto {
  @TrimUpper() @IsString() @Matches(MASTER_CODE_PATTERN, { message: MASTER_CODE_MESSAGE }) code: string;
  @Trim() @IsString() @Length(1, 100) name: string;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() parentId?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateCategoryDto extends PartialType(CreateCategoryDto) {}

export class ListCategoriesQuery extends PaginationQueryDto {
  @IsOptional() @IsIn(['code', 'name', 'createdAt']) sortBy: 'code' | 'name' | 'createdAt' = 'code';
  @IsOptional() @IsIn(['asc', 'desc']) override sortOrder: 'asc' | 'desc' = 'asc';
  @IsOptional() @QueryBoolean() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsUUID() parentId?: string;
}
