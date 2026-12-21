import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import { CreateDeliveryOrderDto, ListDeliveryOrdersQuery, UpdateDeliveryOrderDto } from './dto/delivery-order.dto';
import { DeliveryOrdersService, type DeliveryOrderView } from './delivery-orders.service';

@ApiTags('delivery-orders')
@ApiBearerAuth()
@Controller('delivery-orders')
export class DeliveryOrdersController {
  constructor(private readonly service: DeliveryOrdersService) {}

  @RequirePermissions('sales.read')
  @Get()
  list(@Query() query: ListDeliveryOrdersQuery): Promise<Paginated<DeliveryOrderView>> {
    return this.service.list(query);
  }

  @RequirePermissions('sales.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<DeliveryOrderView> {
    return this.service.findOne(id);
  }

  @RequirePermissions('sales.deliver')
  @Post()
  @ResponseMessage('Surat jalan dibuat')
  create(@Body() dto: CreateDeliveryOrderDto): Promise<DeliveryOrderView> {
    return this.service.create(dto);
  }

  @RequirePermissions('sales.deliver')
  @Patch(':id')
  @ResponseMessage('Surat jalan diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateDeliveryOrderDto): Promise<DeliveryOrderView> {
    return this.service.update(id, dto);
  }

  @RequirePermissions('sales.deliver')
  @Delete(':id')
  @ResponseMessage('Surat jalan dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.service.remove(id);
    return null;
  }

  @RequirePermissions('sales.deliver')
  @Post(':id/post')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Surat jalan diposting')
  post(@Param('id', ParseUUIDPipe) id: string): Promise<DeliveryOrderView> {
    return this.service.post(id);
  }

  @RequirePermissions('sales.deliver')
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Surat jalan dibatalkan')
  cancel(@Param('id', ParseUUIDPipe) id: string): Promise<DeliveryOrderView> {
    return this.service.cancel(id);
  }
}
