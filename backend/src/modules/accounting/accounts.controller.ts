import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsOptional } from 'class-validator';
import { AccountType } from '../../generated/prisma/enums';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { PrismaService } from '../../core/prisma/prisma.service';
import { QueryBoolean } from '../master-data/shared';

class ListAccountsQuery {
  @IsOptional() @IsEnum(AccountType) type?: AccountType;
  @IsOptional() @QueryBoolean() @IsBoolean() isPostable?: boolean;
  @IsOptional() @QueryBoolean() @IsBoolean() isActive?: boolean;
}

export type AccountListItem = {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  isPostable: boolean;
  isActive: boolean;
};

@ApiTags('accounts')
@ApiBearerAuth()
@Controller('accounts')
export class AccountsController {
  constructor(private readonly prisma: PrismaService) {}

  @RequirePermissions('finance.read')
  @Get()
  async list(@Query() query: ListAccountsQuery): Promise<AccountListItem[]> {
    return this.prisma.account.findMany({
      where: {
        deletedAt: null,
        type: query.type,
        isPostable: query.isPostable,
        isActive: query.isActive,
      },
      select: { id: true, code: true, name: true, type: true, isPostable: true, isActive: true },
      orderBy: { code: 'asc' },
    });
  }
}
