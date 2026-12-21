import { IsBoolean, IsIn, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../../common/pagination/pagination-query.dto';
import { IsDateOnly } from '../../../../common/validation/date-only';
import { QueryBoolean } from '../../../master-data/shared';

export class ListBalancesQuery extends PaginationQueryDto {
  @IsOptional() @IsUUID() warehouseId?: string;
  @IsOptional() @IsUUID() productId?: string;
  @IsOptional() @QueryBoolean() @IsBoolean() nonZero?: boolean;
  @IsOptional() @IsIn(['sku', 'qtyOnHand']) sortBy: 'sku' | 'qtyOnHand' = 'sku';
  @IsOptional() @IsIn(['asc', 'desc']) override sortOrder: 'asc' | 'desc' = 'asc';
}

export class ListMovementsQuery extends PaginationQueryDto {
  @IsUUID() productId: string;
  @IsOptional() @IsUUID() warehouseId?: string;
  /** Filter tanggal transaksi (movementDate), inklusif. */
  @IsOptional() @IsDateOnly() from?: string;
  @IsOptional() @IsDateOnly() to?: string;
  @IsOptional() @IsIn(['asc', 'desc']) override sortOrder: 'asc' | 'desc' = 'asc';
}

export class ListLowStockQuery extends PaginationQueryDto {}
