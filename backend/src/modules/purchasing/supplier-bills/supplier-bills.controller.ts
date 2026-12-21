import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import { CreateSupplierBillDto, ListSupplierBillsQuery, UpdateSupplierBillDto } from './dto/supplier-bill.dto';
import { SupplierBillsService, type SupplierBillView } from './supplier-bills.service';

@ApiTags('supplier-bills')
@ApiBearerAuth()
@Controller('supplier-bills')
export class SupplierBillsController {
  constructor(private readonly service: SupplierBillsService) {}

  @RequirePermissions('purchasing.read')
  @Get()
  list(@Query() query: ListSupplierBillsQuery): Promise<Paginated<SupplierBillView>> {
    return this.service.list(query);
  }

  @RequirePermissions('purchasing.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<SupplierBillView> {
    return this.service.findOne(id);
  }

  @RequirePermissions('purchasing.bill')
  @Post()
  @ResponseMessage('Tagihan supplier dibuat')
  create(@Body() dto: CreateSupplierBillDto): Promise<SupplierBillView> {
    return this.service.create(dto);
  }

  @RequirePermissions('purchasing.bill')
  @Patch(':id')
  @ResponseMessage('Tagihan supplier diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSupplierBillDto): Promise<SupplierBillView> {
    return this.service.update(id, dto);
  }

  @RequirePermissions('purchasing.bill')
  @Delete(':id')
  @ResponseMessage('Tagihan supplier dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.service.remove(id);
    return null;
  }

  @RequirePermissions('purchasing.bill')
  @Post(':id/post')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Tagihan supplier diposting')
  post(@Param('id', ParseUUIDPipe) id: string): Promise<SupplierBillView> {
    return this.service.post(id);
  }

  @RequirePermissions('purchasing.bill')
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Tagihan supplier dibatalkan')
  cancel(@Param('id', ParseUUIDPipe) id: string): Promise<SupplierBillView> {
    return this.service.cancel(id);
  }
}
