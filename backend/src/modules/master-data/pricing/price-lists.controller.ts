import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import type { PriceList } from '../../../generated/prisma/client';
import {
  CreatePriceListDto,
  ListPriceListItemsQuery,
  ListPriceListsQuery,
  UpdatePriceListDto,
  UpsertPriceListItemDto,
} from './dto/pricing.dto';
import { PriceListsService, type PriceListItemView } from './price-lists.service';

@ApiTags('price-lists')
@ApiBearerAuth()
@Controller('price-lists')
export class PriceListsController {
  constructor(private readonly service: PriceListsService) {}

  @RequirePermissions('master.read')
  @Get()
  list(@Query() query: ListPriceListsQuery): Promise<Paginated<PriceList>> {
    return this.service.list(query);
  }

  @RequirePermissions('master.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<PriceList> {
    return this.service.findOne(id);
  }

  @RequirePermissions('pricelists.manage')
  @Post()
  @ResponseMessage('Daftar harga dibuat')
  create(@Body() dto: CreatePriceListDto): Promise<PriceList> {
    return this.service.create(dto);
  }

  @RequirePermissions('pricelists.manage')
  @Patch(':id')
  @ResponseMessage('Daftar harga diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePriceListDto): Promise<PriceList> {
    return this.service.update(id, dto);
  }

  @RequirePermissions('pricelists.manage')
  @Delete(':id')
  @ResponseMessage('Daftar harga dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.service.remove(id);
    return null;
  }

  @RequirePermissions('master.read')
  @Get(':id/items')
  listItems(@Param('id', ParseUUIDPipe) id: string, @Query() query: ListPriceListItemsQuery): Promise<Paginated<PriceListItemView>> {
    return this.service.listItems(id, query);
  }

  @RequirePermissions('pricelists.manage')
  @Post(':id/items')
  @ResponseMessage('Harga disimpan')
  upsertItem(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpsertPriceListItemDto): Promise<PriceListItemView> {
    return this.service.upsertItem(id, dto);
  }

  @RequirePermissions('pricelists.manage')
  @Delete(':id/items/:itemId')
  @ResponseMessage('Harga dihapus')
  async removeItem(@Param('id', ParseUUIDPipe) id: string, @Param('itemId', ParseUUIDPipe) itemId: string): Promise<null> {
    await this.service.removeItem(id, itemId);
    return null;
  }
}
