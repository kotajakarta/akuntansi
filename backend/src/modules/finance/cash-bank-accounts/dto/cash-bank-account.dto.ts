import { IsBoolean, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { MASTER_CODE_MESSAGE, MASTER_CODE_PATTERN, QueryBoolean, Trim, TrimUpper } from '../../../master-data/shared';

export class CreateCashBankAccountDto {
  @TrimUpper()
  @IsString()
  @Matches(MASTER_CODE_PATTERN, { message: MASTER_CODE_MESSAGE })
  code: string;

  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name: string;

  @IsUUID()
  accountId: string;

  @IsOptional() @Trim() @IsString() @MaxLength(100) bankName?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(50) accountNumber?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateCashBankAccountDto {
  @IsOptional()
  @TrimUpper()
  @IsString()
  @Matches(MASTER_CODE_PATTERN, { message: MASTER_CODE_MESSAGE })
  code?: string;

  @IsOptional() @Trim() @IsString() @MinLength(1) @MaxLength(100) name?: string;
  @IsOptional() @IsUUID() accountId?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(100) bankName?: string | null;
  @IsOptional() @Trim() @IsString() @MaxLength(50) accountNumber?: string | null;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ListCashBankAccountsQuery extends PaginationQueryDto {
  @IsOptional() @QueryBoolean() @IsBoolean() isActive?: boolean;
}
