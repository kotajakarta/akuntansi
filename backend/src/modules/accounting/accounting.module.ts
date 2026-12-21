import { Global, Module } from '@nestjs/common';
import { AccountMappingsController } from './account-mappings.controller';
import { AccountsController } from './accounts.controller';
import { AccountsService } from './accounts.service';
import { JournalPostingService } from './journal-posting.service';

@Global()
@Module({
  controllers: [AccountsController, AccountMappingsController],
  providers: [JournalPostingService, AccountsService],
  exports: [JournalPostingService],
})
export class AccountingModule {}
