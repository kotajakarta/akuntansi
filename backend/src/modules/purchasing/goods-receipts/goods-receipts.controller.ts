import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import { CreateGoodsReceiptDto, ListGoodsReceiptsQuery, UpdateGoodsReceiptDto } from './dto/goods-receipt.dto';
import { GoodsReceiptsService, type GoodsReceiptView } from './goods-receipts.service';

@ApiTags('goods-receipts')
@ApiBearerAuth()
@Controller('goods-receipts')
export class GoodsReceiptsController {
  constructor(private readonly service: GoodsReceiptsService) {}

  @RequirePermissions('purchasing.read')
  @Get()
  list(@Query() query: ListGoodsReceiptsQuery): Promise<Paginated<GoodsReceiptView>> {
    return this.service.list(query);
  }

  @RequirePermissions('purchasing.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<GoodsReceiptView> {
    return this.service.findOne(id);
  }

  @RequirePermissions('purchasing.receive')
  @Post()
  @ResponseMessage('Penerimaan barang dibuat')
  create(@Body() dto: CreateGoodsReceiptDto): Promise<GoodsReceiptView> {
    return this.service.create(dto);
  }

  @RequirePermissions('purchasing.receive')
  @Patch(':id')
  @ResponseMessage('Penerimaan barang diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateGoodsReceiptDto): Promise<GoodsReceiptView> {
    return this.service.update(id, dto);
  }

  @RequirePermissions('purchasing.receive')
  @Delete(':id')
  @ResponseMessage('Penerimaan barang dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.service.remove(id);
    return null;
  }

  @RequirePermissions('purchasing.receive')
  @Post(':id/post')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Penerimaan barang diposting')
  post(@Param('id', ParseUUIDPipe) id: string): Promise<GoodsReceiptView> {
    return this.service.post(id);
  }

  @RequirePermissions('purchasing.receive')
  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ResponseMessage('Penerimaan barang dibatalkan')
  cancel(@Param('id', ParseUUIDPipe) id: string): Promise<GoodsReceiptView> {
    return this.service.cancel(id);
  }
}
