import { Transform } from 'class-transformer';
import { IsBoolean, IsEmail, IsEnum, IsIn, IsOptional, IsString, IsUrl, IsUUID, Length, Matches, MaxLength } from 'class-validator';
import { AppEnvironment } from '../../../generated/prisma/enums';

const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

export const COMPANY_TIMEZONES = ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'] as const;

/** Whitelist field yang boleh diubah. logoPath sengaja tidak ada (upload menyusul dengan validasi file). */
export class UpdateCompanySettingDto {
  @IsOptional() @Transform(trim) @IsString() @Length(1, 200) name?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(200) legalName?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(500) address?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) city?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) province?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(10) postalCode?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @Transform(trim) @IsEmail({}, { message: 'email tidak valid' }) @MaxLength(150) email?: string;
  @IsOptional() @Transform(trim) @IsUrl({ require_protocol: true }, { message: 'website harus URL lengkap (https://...)' }) @MaxLength(200) website?: string;

  @IsOptional() @Matches(/^\d{16}$/, { message: 'NPWP harus 16 digit angka' }) npwp?: string;
  @IsOptional() @Matches(/^\d{22}$/, { message: 'NITKU harus 22 digit angka' }) nitku?: string;
  @IsOptional() @IsBoolean() isPkp?: boolean;

  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) bankName?: string;
  @IsOptional() @Matches(/^[0-9-]{3,30}$/, { message: 'nomor rekening hanya angka dan strip (3-30)' }) bankAccountNumber?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(150) bankAccountName?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(150) signatoryName?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) signatoryTitle?: string;
  @IsOptional() @IsString() @MaxLength(1000) invoiceFooter?: string;

  @IsOptional() @IsIn(COMPANY_TIMEZONES) timezone?: (typeof COMPANY_TIMEZONES)[number];
  @IsOptional() @IsEnum(AppEnvironment) environment?: AppEnvironment;
  @IsOptional() @IsUUID() defaultTaxRateId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{1,16}(\.\d{1,2})?$/, { message: 'poApprovalThreshold harus angka ≥ 0 dengan maksimal 2 desimal' })
  poApprovalThreshold?: string;
}
