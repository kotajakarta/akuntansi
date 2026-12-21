import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import type { TaxRate } from '../../../generated/prisma/client';
import { CreateTaxRateDto, ListTaxRatesQuery, UpdateTaxRateDto } from './dto/tax-rate.dto';
import { TaxRatesService } from './tax-rates.service';

@ApiTags('tax-rates')
@ApiBearerAuth()
@Controller('tax-rates')
export class TaxRatesController {
  constructor(private readonly service: TaxRatesService) {}

  @RequirePermissions('master.read')
  @Get()
  list(@Query() query: ListTaxRatesQuery): Promise<Paginated<TaxRate>> {
    return this.service.list(query);
  }

  @RequirePermissions('master.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<TaxRate> {
    return this.service.findOne(id);
  }

  @RequirePermissions('master.manage')
  @Post()
  @ResponseMessage('Tarif pajak dibuat')
  create(@Body() dto: CreateTaxRateDto): Promise<TaxRate> {
    return this.service.create(dto);
  }

  @RequirePermissions('master.manage')
  @Patch(':id')
  @ResponseMessage('Tarif pajak diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTaxRateDto): Promise<TaxRate> {
    return this.service.update(id, dto);
  }
}
