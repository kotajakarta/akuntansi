import { Body, Controller, Get, Param, ParseEnumPipe, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../common/http/response-message.decorator';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { AccountMappingKey } from '../../generated/prisma/enums';
import { AccountsService, type AccountMappingItem } from './accounts.service';
import { UpdateAccountMappingDto } from './dto/account.dto';

@ApiTags('account-mappings')
@ApiBearerAuth()
@Controller('account-mappings')
export class AccountMappingsController {
  constructor(private readonly accounts: AccountsService) {}

  @RequirePermissions('finance.read')
  @Get()
  list(): Promise<AccountMappingItem[]> {
    return this.accounts.listMappings();
  }

  @RequirePermissions('finance.coa')
  @Patch(':key')
  @ResponseMessage('Pemetaan akun diperbarui')
  update(
    @Param('key', new ParseEnumPipe(AccountMappingKey)) key: AccountMappingKey,
    @Body() dto: UpdateAccountMappingDto,
  ): Promise<AccountMappingItem> {
    return this.accounts.updateMapping(key, dto.accountId);
  }
}
