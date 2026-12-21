import { Global, Module } from '@nestjs/common';
import { AccountsController } from './accounts.controller';
import { JournalPostingService } from './journal-posting.service';

@Global()
@Module({
  controllers: [AccountsController],
  providers: [JournalPostingService],
  exports: [JournalPostingService],
})
export class AccountingModule {}
