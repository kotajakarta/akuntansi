import { Global, Module } from '@nestjs/common';
import { JournalPostingService } from './journal-posting.service';

@Global()
@Module({
  providers: [JournalPostingService],
  exports: [JournalPostingService],
})
export class AccountingModule {}
