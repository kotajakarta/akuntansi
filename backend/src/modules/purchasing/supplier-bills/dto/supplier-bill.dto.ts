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
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { IsDateOnly } from '../../../../common/validation/date-only';
import { IsPositiveQty, IsUnitPrice } from '../../../../common/validation/decimal';
import { PaymentStatus, PostingStatus } from '../../../../generated/prisma/enums';
import { DISCOUNT_PERCENT_PATTERN } from '../../purchase-orders/dto/purchase-order.dto';

export class SupplierBillLineDto {
  @IsUUID() goodsReceiptLineId: string;
  @IsPositiveQty() qty: string;
  @IsOptional() @IsUnitPrice() unitPrice?: string;
  @IsOptional()
  @IsString()
  @Matches(DISCOUNT_PERCENT_PATTERN, { message: 'discountPercent harus antara 0 sampai 100 (maks 2 desimal)' })
  discountPercent?: string;
  @IsOptional() @IsUUID() taxRateId?: string | null;
}

export class CreateSupplierBillDto {
  @IsUUID() supplierId: string;
  @IsDateOnly() date: string;
  @IsString() @MinLength(1) @MaxLength(100) supplierInvoiceNo: string;
  @IsOptional() @IsString() @MaxLength(30) taxInvoiceNo?: string;
  @IsOptional() @IsDateOnly() dueDate?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SupplierBillLineDto)
  lines: SupplierBillLineDto[];
}

export class UpdateSupplierBillDto {
  @IsOptional() @IsDateOnly() date?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(100) supplierInvoiceNo?: string;
  @IsOptional() @IsString() @MaxLength(30) taxInvoiceNo?: string | null;
  @IsOptional() @IsDateOnly() dueDate?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string | null;
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SupplierBillLineDto)
  lines?: SupplierBillLineDto[];
}

export class ListSupplierBillsQuery extends PaginationQueryDto {
  @IsOptional() @IsUUID() supplierId?: string;
  @IsOptional() @IsEnum(PostingStatus) status?: PostingStatus;
  @IsOptional() @IsEnum(PaymentStatus) paymentStatus?: PaymentStatus;
  @IsOptional() @IsDateOnly() dueBefore?: string;
  @IsOptional() @IsDateOnly() from?: string;
  @IsOptional() @IsDateOnly() to?: string;
}
