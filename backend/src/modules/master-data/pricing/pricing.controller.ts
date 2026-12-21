import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { parseDateOnly, todayIn } from '../../../common/validation/date-only';
import { toDecimal } from '../../../common/validation/decimal';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { ResolvePriceQuery } from './dto/pricing.dto';
import { PricingService, type ResolvedPrice } from './pricing.service';

@ApiTags('pricing')
@ApiBearerAuth()
@Controller('pricing')
export class PricingController {
  constructor(
    private readonly pricing: PricingService,
    private readonly prisma: PrismaService,
  ) {}

  @RequirePermissions('master.read')
  @Get('resolve')
  async resolve(@Query() query: ResolvePriceQuery): Promise<ResolvedPrice> {
    let date = query.date;
    if (!date) {
      const setting = await this.prisma.companySetting.findUniqueOrThrow({ where: { id: 1 }, select: { timezone: true } });
      date = todayIn(setting.timezone);
    }
    return this.pricing.resolve({
      customerId: query.customerId,
      productId: query.productId,
      uomId: query.uomId,
      qty: toDecimal(query.qty),
      date: parseDateOnly(date),
    });
  }
}
