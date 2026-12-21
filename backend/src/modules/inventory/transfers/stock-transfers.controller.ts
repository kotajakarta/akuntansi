import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import { CreateStockTransferDto, ListStockTransfersQuery, UpdateStockTransferDto } from './dto/stock-transfer.dto';
import { StockTransfersService, type StockTransferView } from './stock-transfers.service';

@ApiTags('stock-transfers')
@ApiBearerAuth()
@Controller('stock-transfers')
export class StockTransfersController {
  constructor(private readonly service: StockTransfersService) {}

  @RequirePermissions('inventory.read')
  @Get()
  list(@Query() query: ListStockTransfersQuery): Promise<Paginated<StockTransferView>> {
    return this.service.list(query);
  }

  @RequirePermissions('inventory.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<StockTransferView> {
    return this.service.findOne(id);
  }

  @RequirePermissions('inventory.transfer')
  @Post()
  @ResponseMessage('Transfer stok dibuat')
  create(@Body() dto: CreateStockTransferDto): Promise<StockTransferView> {
    return this.service.create(dto);
  }

  @RequirePermissions('inventory.transfer')
  @Patch(':id')
  @ResponseMessage('Transfer stok diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateStockTransferDto): Promise<StockTransferView> {
    return this.service.update(id, dto);
  }

  @RequirePermissions('inventory.transfer')
  @Delete(':id')
  @ResponseMessage('Transfer stok dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.service.remove(id);
    return null;
  }

  @RequirePermissions('inventory.transfer')
  @Post(':id/ship')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Transfer stok dikirim')
  ship(@Param('id', ParseUUIDPipe) id: string): Promise<StockTransferView> {
    return this.service.ship(id);
  }

  @RequirePermissions('inventory.transfer')
  @Post(':id/receive')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Transfer stok diterima')
  receive(@Param('id', ParseUUIDPipe) id: string): Promise<StockTransferView> {
    return this.service.receive(id);
  }

  @RequirePermissions('inventory.transfer')
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Transfer stok dibatalkan')
  cancel(@Param('id', ParseUUIDPipe) id: string): Promise<StockTransferView> {
    return this.service.cancel(id);
  }
}
