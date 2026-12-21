import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { CurrentUser } from '../../../core/auth/decorators/current-user.decorator';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import type { AuthUser } from '../../../core/auth/types/auth-user';
import { CancelSalesOrderDto, CreateSalesOrderDto, ListSalesOrdersQuery, UpdateSalesOrderDto } from './dto/sales-order.dto';
import { SalesOrdersService, type SalesOrderView } from './sales-orders.service';

@ApiTags('sales-orders')
@ApiBearerAuth()
@Controller('sales-orders')
export class SalesOrdersController {
  constructor(private readonly service: SalesOrdersService) {}

  @RequirePermissions('sales.read')
  @Get()
  list(@Query() query: ListSalesOrdersQuery): Promise<Paginated<SalesOrderView>> {
    return this.service.list(query);
  }

  @RequirePermissions('sales.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<SalesOrderView> {
    return this.service.findOne(id);
  }

  @RequirePermissions('sales.manage')
  @Post()
  @ResponseMessage('Sales Order dibuat')
  create(@Body() dto: CreateSalesOrderDto, @CurrentUser() user: AuthUser): Promise<SalesOrderView> {
    return this.service.create(dto, user);
  }

  @RequirePermissions('sales.manage')
  @Patch(':id')
  @ResponseMessage('Sales Order diperbarui')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSalesOrderDto,
    @CurrentUser() user: AuthUser,
  ): Promise<SalesOrderView> {
    return this.service.update(id, dto, user);
  }

  @RequirePermissions('sales.manage')
  @Delete(':id')
  @ResponseMessage('Sales Order dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.service.remove(id);
    return null;
  }

  @RequirePermissions('sales.manage')
  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Sales Order dikonfirmasi')
  confirm(@Param('id', ParseUUIDPipe) id: string): Promise<SalesOrderView> {
    return this.service.confirm(id);
  }

  @RequirePermissions('sales.manage')
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Sales Order dibatalkan')
  cancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelSalesOrderDto): Promise<SalesOrderView> {
    return this.service.cancel(id, dto.reason);
  }
}
