import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min, ValidateIf } from 'class-validator';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { IsDateOnly } from '../../../../common/validation/date-only';
import { QueryBoolean, Trim, TrimUpper } from '../../shared';

export class CreateTaxRateDto {
  @TrimUpper() @IsString() @Matches(/^[A-Z0-9_]{2,30}$/, { message: 'kode tarif hanya huruf besar, angka, garis bawah (2-30)' }) code: string;
  @Trim() @IsString() @Length(1, 100) name: string;
  @IsString() @Matches(/^\d{1,2}(\.\d{1,2})?$/, { message: 'ratePercent harus 0-99.99 dengan maksimal 2 desimal' }) ratePercent: string;
  @IsInt() @Min(1) @Max(1000) dppNumerator: number;
  @IsInt() @Min(1) @Max(1000) dppDenominator: number;
  @IsDateOnly() validFrom: string;
  @IsOptional() @IsDateOnly() validTo?: string;
}

/** Field tarif (persen, DPP, berlaku dari) tidak bisa diubah: buat tarif baru. */
export class UpdateTaxRateDto {
  @IsOptional() @Trim() @IsString() @Length(1, 100) name?: string;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsDateOnly() validTo?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ListTaxRatesQuery extends PaginationQueryDto {
  @IsOptional() @IsIn(['code', 'name', 'validFrom', 'createdAt']) sortBy: 'code' | 'name' | 'validFrom' | 'createdAt' = 'code';
  @IsOptional() @IsIn(['asc', 'desc']) override sortOrder: 'asc' | 'desc' = 'asc';
  @IsOptional() @QueryBoolean() @IsBoolean() isActive?: boolean;
}
