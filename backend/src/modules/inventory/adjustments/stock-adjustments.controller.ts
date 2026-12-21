import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import { CreateStockAdjustmentDto, ListStockAdjustmentsQuery, RejectDto, UpdateStockAdjustmentDto } from './dto/stock-adjustment.dto';
import { StockAdjustmentsService, type StockAdjustmentView } from './stock-adjustments.service';

@ApiTags('stock-adjustments')
@ApiBearerAuth()
@Controller('stock-adjustments')
export class StockAdjustmentsController {
  constructor(private readonly service: StockAdjustmentsService) {}

  @RequirePermissions('inventory.read')
  @Get()
  list(@Query() query: ListStockAdjustmentsQuery): Promise<Paginated<StockAdjustmentView>> {
    return this.service.list(query);
  }

  @RequirePermissions('inventory.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<StockAdjustmentView> {
    return this.service.findOne(id);
  }

  @RequirePermissions('inventory.adjust')
  @Post()
  @ResponseMessage('Penyesuaian stok dibuat')
  create(@Body() dto: CreateStockAdjustmentDto): Promise<StockAdjustmentView> {
    return this.service.create(dto);
  }

  @RequirePermissions('inventory.adjust')
  @Patch(':id')
  @ResponseMessage('Penyesuaian stok diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateStockAdjustmentDto): Promise<StockAdjustmentView> {
    return this.service.update(id, dto);
  }

  @RequirePermissions('inventory.adjust')
  @Delete(':id')
  @ResponseMessage('Penyesuaian stok dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.service.remove(id);
    return null;
  }

  @RequirePermissions('inventory.adjust')
  @Post(':id/submit')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Penyesuaian stok diajukan')
  submit(@Param('id', ParseUUIDPipe) id: string): Promise<StockAdjustmentView> {
    return this.service.submit(id);
  }

  @RequirePermissions('inventory.approve')
  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Penyesuaian stok disetujui')
  approve(@Param('id', ParseUUIDPipe) id: string): Promise<StockAdjustmentView> {
    return this.service.approve(id);
  }

  @RequirePermissions('inventory.approve')
  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Penyesuaian stok ditolak')
  reject(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RejectDto): Promise<StockAdjustmentView> {
    return this.service.reject(id, dto.reason);
  }

  @RequirePermissions('inventory.adjust')
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Penyesuaian stok dibatalkan')
  cancel(@Param('id', ParseUUIDPipe) id: string): Promise<StockAdjustmentView> {
    return this.service.cancel(id);
  }
}
