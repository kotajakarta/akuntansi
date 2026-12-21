import { PartialType } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsOptional, IsString, IsUUID, Length, Matches, ValidateIf } from 'class-validator';
import { AccountType, NormalBalance } from '../../../generated/prisma/enums';
import { MASTER_CODE_MESSAGE, MASTER_CODE_PATTERN, QueryBoolean, Trim, TrimUpper } from '../../master-data/shared';

export class ListAccountsQuery {
  @IsOptional() @IsEnum(AccountType) type?: AccountType;
  @IsOptional() @QueryBoolean() @IsBoolean() isPostable?: boolean;
  @IsOptional() @QueryBoolean() @IsBoolean() isActive?: boolean;
}

export class CreateAccountDto {
  @TrimUpper() @IsString() @Matches(MASTER_CODE_PATTERN, { message: MASTER_CODE_MESSAGE }) code: string;
  @Trim() @IsString() @Length(1, 150) name: string;
  @IsEnum(AccountType) type: AccountType;
  /** Default mengikuti tipe (ASSET/EXPENSE → DEBIT, lainnya → CREDIT). */
  @IsOptional() @IsEnum(NormalBalance) normalBalance?: NormalBalance;
  /** `null` = akun akar. */
  @IsOptional() @ValidateIf((_, value) => value !== null) @IsUUID() parentId?: string | null;
  @IsBoolean() isPostable: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateAccountDto extends PartialType(CreateAccountDto) {}

export class UpdateAccountMappingDto {
  @IsUUID() accountId: string;
}
