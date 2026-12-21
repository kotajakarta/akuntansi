import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import { CreateSalesReturnDto, ListSalesReturnsQuery, UpdateSalesReturnDto } from './dto/sales-return.dto';
import { SalesReturnsService, type SalesReturnView } from './sales-returns.service';

@ApiTags('sales-returns')
@ApiBearerAuth()
@Controller('sales-returns')
export class SalesReturnsController {
  constructor(private readonly service: SalesReturnsService) {}

  @RequirePermissions('sales.read')
  @Get()
  list(@Query() query: ListSalesReturnsQuery): Promise<Paginated<SalesReturnView>> {
    return this.service.list(query);
  }

  @RequirePermissions('sales.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<SalesReturnView> {
    return this.service.findOne(id);
  }

  @RequirePermissions('sales.return')
  @Post()
  @ResponseMessage('Retur penjualan dibuat')
  create(@Body() dto: CreateSalesReturnDto): Promise<SalesReturnView> {
    return this.service.create(dto);
  }

  @RequirePermissions('sales.return')
  @Patch(':id')
  @ResponseMessage('Retur penjualan diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSalesReturnDto): Promise<SalesReturnView> {
    return this.service.update(id, dto);
  }

  @RequirePermissions('sales.return')
  @Delete(':id')
  @ResponseMessage('Retur penjualan dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.service.remove(id);
    return null;
  }

  @RequirePermissions('sales.return')
  @Post(':id/post')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Retur penjualan diposting')
  post(@Param('id', ParseUUIDPipe) id: string): Promise<SalesReturnView> {
    return this.service.post(id);
  }

  @RequirePermissions('sales.return')
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Retur penjualan dibatalkan')
  cancel(@Param('id', ParseUUIDPipe) id: string): Promise<SalesReturnView> {
    return this.service.cancel(id);
  }
}
