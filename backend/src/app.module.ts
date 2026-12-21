import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AuthModule } from './core/auth/auth.module';
import { AuditModule } from './core/audit/audit.module';
import { AppConfigModule } from './core/config/config.module';
import { HealthModule } from './core/health/health.module';
import { NumberingModule } from './core/numbering/numbering.module';
import { PrismaModule } from './core/prisma/prisma.module';
import { SettingsModule } from './core/settings/settings.module';
import { AccountingModule } from './modules/accounting/accounting.module';
import { FinanceModule } from './modules/finance/finance.module';
import { I18nModule } from './modules/i18n/i18n.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { MasterDataModule } from './modules/master-data/master-data.module';
import { PurchasingModule } from './modules/purchasing/purchasing.module';
import { ReportingModule } from './modules/reporting/reporting.module';
import { SalesModule } from './modules/sales/sales.module';
import { UsersModule } from './core/users/users.module';
import { RequestContextModule } from './core/request-context/request-context.module';

@Module({
  imports: [
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 100 }],
      errorMessage: 'Terlalu banyak permintaan, coba lagi nanti',
    }),
    AppConfigModule, PrismaModule, RequestContextModule, AuditModule, NumberingModule, AuthModule, UsersModule, SettingsModule, HealthModule, MasterDataModule, InventoryModule, AccountingModule, PurchasingModule, SalesModule, FinanceModule, ReportingModule, I18nModule],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
