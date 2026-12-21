import { Transform } from 'class-transformer';
import { IsISO8601, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/pagination/pagination-query.dto';

const trim = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim() : value);

export class ListAuditLogsQuery extends PaginationQueryDto {
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) entityType?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(100) entityId?: string;
  @IsOptional() @IsUUID() actorId?: string;
  @IsOptional() @Transform(trim) @IsString() @MaxLength(30) action?: string;
  @IsOptional() @IsISO8601() from?: string;
  @IsOptional() @IsISO8601() to?: string;
}
