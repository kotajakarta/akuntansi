import { Module } from '@nestjs/common';
import { AuditModule } from './core/audit/audit.module';
import { AppConfigModule } from './core/config/config.module';
import { HealthModule } from './core/health/health.module';
import { PrismaModule } from './core/prisma/prisma.module';
import { RequestContextModule } from './core/request-context/request-context.module';

@Module({
  imports: [AppConfigModule, PrismaModule, RequestContextModule, AuditModule, HealthModule],
})
export class AppModule {}
