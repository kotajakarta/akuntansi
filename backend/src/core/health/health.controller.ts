import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export type HealthStatus = { status: 'ok'; database: 'up' };

@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async check(): Promise<HealthStatus> {
    await this.prisma.$queryRaw`SELECT 1`;
    return { status: 'ok', database: 'up' };
  }
}
