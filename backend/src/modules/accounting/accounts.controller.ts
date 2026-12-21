import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../common/http/response-message.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { AccountsService, type AccountListItem } from './accounts.service';
import { CreateAccountDto, ListAccountsQuery, UpdateAccountDto } from './dto/account.dto';

export type { AccountListItem } from './accounts.service';

@ApiTags('accounts')
@ApiBearerAuth()
@Controller('accounts')
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @RequirePermissions('finance.read')
  @Get()
  list(@Query() query: ListAccountsQuery): Promise<AccountListItem[]> {
    return this.accounts.list(query);
  }

  @RequirePermissions('finance.coa')
  @Post()
  @ResponseMessage('Akun dibuat')
  create(@Body() dto: CreateAccountDto): Promise<AccountListItem> {
    return this.accounts.create(dto);
  }

  @RequirePermissions('finance.coa')
  @Patch(':id')
  @ResponseMessage('Akun diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAccountDto): Promise<AccountListItem> {
    return this.accounts.update(id, dto);
  }

  @RequirePermissions('finance.coa')
  @Delete(':id')
  @ResponseMessage('Akun dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.accounts.remove(id);
    return null;
  }
}
