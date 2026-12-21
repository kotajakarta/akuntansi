import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateBy,
  ValidateNested,
  type ValidationOptions,
} from 'class-validator';
import { applyDecorators } from '@nestjs/common';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { IsDateOnly } from '../../../../common/validation/date-only';
import { IsMoney } from '../../../../common/validation/decimal';
import { Prisma } from '../../../../generated/prisma/client';
import { PaymentDirection, PostingStatus } from '../../../../generated/prisma/enums';

const MONEY_PATTERN = /^\d{1,16}(\.\d{1,2})?$/;

function IsPositiveMoney(options?: ValidationOptions): PropertyDecorator {
  return applyDecorators(
    IsMoney(options),
    ValidateBy(
      {
        name: 'isPositiveMoney',
        validator: {
          validate: (value: unknown): boolean =>
            typeof value === 'string' && MONEY_PATTERN.test(value) && new Prisma.Decimal(value).gt(0),
          defaultMessage: (): string => '$property harus lebih dari 0',
        },
      },
      options,
    ),
  );
}

export class PaymentAllocationDto {
  @IsOptional() @IsUUID() supplierBillId?: string;
  @IsOptional() @IsUUID() salesInvoiceId?: string;
  @IsPositiveMoney() amount: string;
}

export class CreatePaymentDto {
  @IsEnum(PaymentDirection) direction: PaymentDirection;
  @IsDateOnly() date: string;
  @IsUUID() cashBankAccountId: string;
  @IsOptional() @IsUUID() supplierId?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsPositiveMoney() amount: string;
  @IsOptional() @IsString() @MaxLength(100) reference?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PaymentAllocationDto)
  allocations: PaymentAllocationDto[];
}

export class UpdatePaymentDto {
  @IsOptional() @IsDateOnly() date?: string;
  @IsOptional() @IsUUID() cashBankAccountId?: string;
  @IsOptional() @IsPositiveMoney() amount?: string;
  @IsOptional() @IsString() @MaxLength(100) reference?: string | null;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string | null;
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PaymentAllocationDto)
  allocations?: PaymentAllocationDto[];
}

export class ListPaymentsQuery extends PaginationQueryDto {
  @IsOptional() @IsEnum(PaymentDirection) direction?: PaymentDirection;
  @IsOptional() @IsUUID() supplierId?: string;
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsUUID() cashBankAccountId?: string;
  @IsOptional() @IsEnum(PostingStatus) status?: PostingStatus;
  @IsOptional() @IsDateOnly() from?: string;
  @IsOptional() @IsDateOnly() to?: string;
}
