import { PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsDefined,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateBy,
  ValidateIf,
  type ValidationArguments,
} from 'class-validator';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { IsMoney } from '../../../../common/validation/decimal';
import { TaxIdType } from '../../../../generated/prisma/enums';
import { MASTER_CODE_MESSAGE, MASTER_CODE_PATTERN, QueryBoolean, Trim, TrimUpper } from '../../shared';

const TAX_ID_RULES: Record<TaxIdType, { pattern: RegExp; message: string }> = {
  NPWP: { pattern: /^\d{16}$/, message: 'NPWP harus 16 digit angka' },
  NIK: { pattern: /^\d{16}$/, message: 'NIK harus 16 digit angka' },
  PASPOR: { pattern: /^[A-Z0-9]{5,20}$/, message: 'nomor paspor 5-20 huruf besar/angka' },
  LAINNYA: { pattern: /^.{1,30}$/, message: 'nomor identitas maksimal 30 karakter' },
};

/** Nomor identitas pajak sesuai jenisnya (taxIdType di objek yang sama). */
function IsTaxIdNumber(): PropertyDecorator {
  return ValidateBy({
    name: 'isTaxIdNumber',
    validator: {
      validate: (value: unknown, args?: ValidationArguments): boolean => {
        const type = (args?.object as { taxIdType?: unknown }).taxIdType;
        if (typeof value !== 'string' || typeof type !== 'string' || !(type in TAX_ID_RULES)) return false;
        return TAX_ID_RULES[type as TaxIdType].pattern.test(value);
      },
      defaultMessage: (args?: ValidationArguments): string => {
        const type = (args?.object as { taxIdType?: unknown }).taxIdType;
        return typeof type === 'string' && type in TAX_ID_RULES
          ? TAX_ID_RULES[type as TaxIdType].message
          : 'taxIdNumber wajib bersama taxIdType yang valid';
      },
    },
  });
}

const hasTaxId = (o: { taxIdType?: unknown; taxIdNumber?: unknown }): boolean =>
  o.taxIdType !== undefined || o.taxIdNumber !== undefined;

/** Field bersama supplier & customer. taxIdType dan taxIdNumber selalu dikirim berpasangan. */
export class PartnerBaseDto {
  @TrimUpper() @IsString() @Matches(MASTER_CODE_PATTERN, { message: MASTER_CODE_MESSAGE }) code: string;
  @Trim() @IsString() @Length(1, 200) name: string;
  @IsOptional() @Trim() @IsString() @MaxLength(500) address?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(100) city?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @Trim() @IsEmail({}, { message: 'email tidak valid' }) @MaxLength(150) email?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(150) contactPerson?: string;
  @ValidateIf(hasTaxId) @IsDefined({ message: 'taxIdType wajib bersama taxIdNumber' }) @IsEnum(TaxIdType) taxIdType?: TaxIdType;
  @ValidateIf(hasTaxId) @IsDefined({ message: 'taxIdNumber wajib bersama taxIdType' }) @Trim() @IsTaxIdNumber() taxIdNumber?: string;
  @IsOptional() @Matches(/^\d{22}$/, { message: 'NITKU harus 22 digit angka' }) nitku?: string;
  @IsOptional() @IsBoolean() isPkp?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
  /** Kategori partner bertipe sesuai (CUSTOMER/SUPPLIER); null melepas kategori. */
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() partnerCategoryId?: string | null;
}

export class CreateSupplierDto extends PartnerBaseDto {
  @IsOptional() @IsInt() @Min(0) @Max(365) paymentTermDays?: number;
}
export class UpdateSupplierDto extends PartialType(CreateSupplierDto) {}

/** creditLimit, paymentTermDays, priceListId hanya lewat PATCH /customers/:id/terms. */
export class CreateCustomerDto extends PartnerBaseDto {}
export class UpdateCustomerDto extends PartialType(CreateCustomerDto) {}

export class CustomerTermsDto {
  @IsOptional() @IsMoney() creditLimit?: string;
  @IsOptional() @IsInt() @Min(0) @Max(365) paymentTermDays?: number;
  @IsOptional() @ValidateIf((_o, v) => v !== null) @IsUUID() priceListId?: string | null;
}

export class ListPartnersQuery extends PaginationQueryDto {
  @IsOptional() @IsIn(['code', 'name', 'createdAt']) sortBy: 'code' | 'name' | 'createdAt' = 'code';
  @IsOptional() @IsIn(['asc', 'desc']) override sortOrder: 'asc' | 'desc' = 'asc';
  @IsOptional() @QueryBoolean() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsUUID() partnerCategoryId?: string;
}
