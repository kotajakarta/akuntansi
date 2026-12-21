import { PartialType } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Length, Matches } from 'class-validator';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { Trim, TrimUpper } from '../../shared';

export class CreateUomDto {
  @TrimUpper() @IsString() @Matches(/^[A-Z0-9]{1,10}$/, { message: 'kode satuan hanya huruf besar dan angka (maks 10)' }) code: string;
  @Trim() @IsString() @Length(1, 50) name: string;
}

export class UpdateUomDto extends PartialType(CreateUomDto) {}

export class ListUomsQuery extends PaginationQueryDto {
  @IsOptional() @IsIn(['code', 'name', 'createdAt']) sortBy: 'code' | 'name' | 'createdAt' = 'code';
  @IsOptional() @IsIn(['asc', 'desc']) override sortOrder: 'asc' | 'desc' = 'asc';
}
