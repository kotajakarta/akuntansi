import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import {
  CreateCashBankAccountDto,
  ListCashBankAccountsQuery,
  UpdateCashBankAccountDto,
} from './dto/cash-bank-account.dto';
import { CashBankAccountsService, type CashBankAccountView } from './cash-bank-accounts.service';

@ApiTags('cash-bank-accounts')
@ApiBearerAuth()
@Controller('cash-bank-accounts')
export class CashBankAccountsController {
  constructor(private readonly service: CashBankAccountsService) {}

  @RequirePermissions('finance.read')
  @Get()
  list(@Query() query: ListCashBankAccountsQuery): Promise<Paginated<CashBankAccountView>> {
    return this.service.list(query);
  }

  @RequirePermissions('finance.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<CashBankAccountView> {
    return this.service.findOne(id);
  }

  @RequirePermissions('finance.cashbank')
  @Post()
  @ResponseMessage('Akun kas/bank dibuat')
  create(@Body() dto: CreateCashBankAccountDto): Promise<CashBankAccountView> {
    return this.service.create(dto);
  }

  @RequirePermissions('finance.cashbank')
  @Patch(':id')
  @ResponseMessage('Akun kas/bank diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCashBankAccountDto): Promise<CashBankAccountView> {
    return this.service.update(id, dto);
  }

  @RequirePermissions('finance.cashbank')
  @Delete(':id')
  @ResponseMessage('Akun kas/bank dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.service.remove(id);
    return null;
  }
}
