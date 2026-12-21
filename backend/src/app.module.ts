import { Module } from '@nestjs/common';
import { AuthModule } from './core/auth/auth.module';
import { AuditModule } from './core/audit/audit.module';
import { AppConfigModule } from './core/config/config.module';
import { HealthModule } from './core/health/health.module';
import { NumberingModule } from './core/numbering/numbering.module';
import { PrismaModule } from './core/prisma/prisma.module';
import { SettingsModule } from './core/settings/settings.module';
import { UsersModule } from './core/users/users.module';
import { RequestContextModule } from './core/request-context/request-context.module';

@Module({
  imports: [AppConfigModule, PrismaModule, RequestContextModule, AuditModule, NumberingModule, AuthModule, UsersModule, SettingsModule, HealthModule],
})
export class AppModule {}
