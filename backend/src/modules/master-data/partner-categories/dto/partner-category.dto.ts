import { OmitType, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsIn, IsOptional, IsString, Length, Matches, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { PartnerType } from '../../../../generated/prisma/enums';
import { MASTER_CODE_MESSAGE, MASTER_CODE_PATTERN, QueryBoolean, Trim, TrimUpper } from '../../shared';

export class CreatePartnerCategoryDto {
  @IsEnum(PartnerType) type: PartnerType;
  @TrimUpper() @IsString() @Matches(MASTER_CODE_PATTERN, { message: MASTER_CODE_MESSAGE }) code: string;
  @Trim() @IsString() @Length(1, 100) name: string;
  @IsOptional() @Trim() @IsString() @MaxLength(500) description?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

/** `type` sengaja tidak bisa diubah: partner yang sudah memakai kategori ini harus tetap cocok tipenya. */
export class UpdatePartnerCategoryDto extends PartialType(OmitType(CreatePartnerCategoryDto, ['type'] as const)) {}

export class ListPartnerCategoriesQuery extends PaginationQueryDto {
  @IsOptional() @IsIn(['code', 'name', 'createdAt']) sortBy: 'code' | 'name' | 'createdAt' = 'code';
  @IsOptional() @IsIn(['asc', 'desc']) override sortOrder: 'asc' | 'desc' = 'asc';
  @IsOptional() @IsEnum(PartnerType) type?: PartnerType;
  @IsOptional() @QueryBoolean() @IsBoolean() isActive?: boolean;
}
