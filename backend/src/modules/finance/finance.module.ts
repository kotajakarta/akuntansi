import { Module } from '@nestjs/common';
import { PurchasingModule } from '../purchasing/purchasing.module';
import { SalesModule } from '../sales/sales.module';
import { CashBankAccountsController } from './cash-bank-accounts/cash-bank-accounts.controller';
import { CashBankAccountsService } from './cash-bank-accounts/cash-bank-accounts.service';
import { PaymentsController } from './payments/payments.controller';
import { PaymentsService } from './payments/payments.service';

@Module({
  imports: [PurchasingModule, SalesModule],
  controllers: [CashBankAccountsController, PaymentsController],
  providers: [CashBankAccountsService, PaymentsService],
  exports: [CashBankAccountsService, PaymentsService],
})
export class FinanceModule {}
