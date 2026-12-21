import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import {
  CreateSalesInvoiceDto,
  ListSalesInvoicesQuery,
  UpdateSalesInvoiceDto,
  UpdateTaxInvoiceDto,
} from './dto/sales-invoice.dto';
import { SalesInvoicesService, type SalesInvoiceView } from './sales-invoices.service';

@ApiTags('sales-invoices')
@ApiBearerAuth()
@Controller('sales-invoices')
export class SalesInvoicesController {
  constructor(private readonly service: SalesInvoicesService) {}

  @RequirePermissions('sales.read')
  @Get()
  list(@Query() query: ListSalesInvoicesQuery): Promise<Paginated<SalesInvoiceView>> {
    return this.service.list(query);
  }

  @RequirePermissions('sales.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<SalesInvoiceView> {
    return this.service.findOne(id);
  }

  @RequirePermissions('sales.invoice')
  @Post()
  @ResponseMessage('Invoice penjualan dibuat')
  create(@Body() dto: CreateSalesInvoiceDto): Promise<SalesInvoiceView> {
    return this.service.create(dto);
  }

  @RequirePermissions('sales.invoice')
  @Patch(':id')
  @ResponseMessage('Invoice penjualan diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSalesInvoiceDto): Promise<SalesInvoiceView> {
    return this.service.update(id, dto);
  }

  @RequirePermissions('sales.invoice')
  @Delete(':id')
  @ResponseMessage('Invoice penjualan dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.service.remove(id);
    return null;
  }

  @RequirePermissions('sales.invoice')
  @Post(':id/post')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Invoice penjualan diposting')
  post(@Param('id', ParseUUIDPipe) id: string): Promise<SalesInvoiceView> {
    return this.service.post(id);
  }

  @RequirePermissions('sales.invoice')
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Invoice penjualan dibatalkan')
  cancel(@Param('id', ParseUUIDPipe) id: string): Promise<SalesInvoiceView> {
    return this.service.cancel(id);
  }

  @RequirePermissions('sales.invoice')
  @Patch(':id/tax-invoice')
  @ResponseMessage('Faktur pajak diperbarui')
  updateTaxInvoice(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateTaxInvoiceDto): Promise<SalesInvoiceView> {
    return this.service.updateTaxInvoice(id, dto);
  }
}
