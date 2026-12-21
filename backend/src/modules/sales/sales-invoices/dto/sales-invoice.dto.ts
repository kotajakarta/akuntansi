import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { IsDateOnly } from '../../../../common/validation/date-only';
import { IsMoney, IsPositiveQty } from '../../../../common/validation/decimal';
import { PaymentStatus, PostingStatus } from '../../../../generated/prisma/enums';

export class SalesInvoiceLineDto {
  @IsUUID() deliveryOrderLineId: string;
  @IsPositiveQty() qty: string;
}

export class CreateSalesInvoiceDto {
  @IsUUID() salesOrderId: string;
  @IsDateOnly() date: string;
  @IsOptional() @IsDateOnly() dueDate?: string;
  @IsOptional() @IsMoney() headerDiscountAmount?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SalesInvoiceLineDto)
  lines: SalesInvoiceLineDto[];
}

export class UpdateSalesInvoiceDto {
  @IsOptional() @IsDateOnly() date?: string;
  @IsOptional() @IsDateOnly() dueDate?: string;
  @IsOptional() @IsMoney() headerDiscountAmount?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string | null;
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SalesInvoiceLineDto)
  lines?: SalesInvoiceLineDto[];
}

export class UpdateTaxInvoiceDto {
  @IsString()
  @Matches(/^\d{13,20}$/, { message: 'taxInvoiceNo harus berupa 13 sampai 20 digit angka' })
  taxInvoiceNo: string;

  @IsDateOnly()
  taxInvoiceDate: string;
}

export class ListSalesInvoicesQuery extends PaginationQueryDto {
  @IsOptional() @IsUUID() customerId?: string;
  @IsOptional() @IsEnum(PostingStatus) status?: PostingStatus;
  @IsOptional() @IsEnum(PaymentStatus) paymentStatus?: PaymentStatus;
  @IsOptional() @IsDateOnly() dueBefore?: string;
  @IsOptional() @IsDateOnly() from?: string;
  @IsOptional() @IsDateOnly() to?: string;
}
