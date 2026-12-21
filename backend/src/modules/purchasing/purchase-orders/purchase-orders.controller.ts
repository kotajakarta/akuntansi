import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import {
  CancelPurchaseOrderDto,
  CreatePurchaseOrderDto,
  ListPurchaseOrdersQuery,
  RejectPurchaseOrderDto,
  UpdatePurchaseOrderDto,
} from './dto/purchase-order.dto';
import { PurchaseOrdersService, type PurchaseOrderView } from './purchase-orders.service';

@ApiTags('purchase-orders')
@ApiBearerAuth()
@Controller('purchase-orders')
export class PurchaseOrdersController {
  constructor(private readonly service: PurchaseOrdersService) {}

  @RequirePermissions('purchasing.read')
  @Get()
  list(@Query() query: ListPurchaseOrdersQuery): Promise<Paginated<PurchaseOrderView>> {
    return this.service.list(query);
  }

  @RequirePermissions('purchasing.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<PurchaseOrderView> {
    return this.service.findOne(id);
  }

  @RequirePermissions('purchasing.manage')
  @Post()
  @ResponseMessage('Purchase Order dibuat')
  create(@Body() dto: CreatePurchaseOrderDto): Promise<PurchaseOrderView> {
    return this.service.create(dto);
  }

  @RequirePermissions('purchasing.manage')
  @Patch(':id')
  @ResponseMessage('Purchase Order diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePurchaseOrderDto): Promise<PurchaseOrderView> {
    return this.service.update(id, dto);
  }

  @RequirePermissions('purchasing.manage')
  @Delete(':id')
  @ResponseMessage('Purchase Order dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.service.remove(id);
    return null;
  }

  @RequirePermissions('purchasing.manage')
  @Post(':id/submit')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Purchase Order diajukan')
  submit(@Param('id', ParseUUIDPipe) id: string): Promise<PurchaseOrderView> {
    return this.service.submit(id);
  }

  @RequirePermissions('purchasing.approve')
  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Purchase Order disetujui')
  approve(@Param('id', ParseUUIDPipe) id: string): Promise<PurchaseOrderView> {
    return this.service.approve(id);
  }

  @RequirePermissions('purchasing.approve')
  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Purchase Order ditolak')
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectPurchaseOrderDto): Promise<PurchaseOrderView> {
    return this.service.reject(id, dto.reason);
  }

  @RequirePermissions('purchasing.manage')
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Purchase Order dibatalkan')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelPurchaseOrderDto): Promise<PurchaseOrderView> {
    return this.service.cancel(id, dto.reason);
  }
}
