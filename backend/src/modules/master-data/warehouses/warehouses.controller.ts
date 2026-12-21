import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import type { Warehouse } from '../../../generated/prisma/client';
import { CreateWarehouseDto, ListWarehousesQuery, UpdateWarehouseDto } from './dto/warehouse.dto';
import { WarehousesService } from './warehouses.service';

@ApiTags('warehouses')
@ApiBearerAuth()
@Controller('warehouses')
export class WarehousesController {
  constructor(private readonly service: WarehousesService) {}

  @RequirePermissions('master.read')
  @Get()
  list(@Query() query: ListWarehousesQuery): Promise<Paginated<Warehouse>> {
    return this.service.list(query);
  }

  @RequirePermissions('master.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<Warehouse> {
    return this.service.findOne(id);
  }

  @RequirePermissions('master.manage')
  @Post()
  @ResponseMessage('Gudang dibuat')
  create(@Body() dto: CreateWarehouseDto): Promise<Warehouse> {
    return this.service.create(dto);
  }

  @RequirePermissions('master.manage')
  @Patch(':id')
  @ResponseMessage('Gudang diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateWarehouseDto): Promise<Warehouse> {
    return this.service.update(id, dto);
  }

  @RequirePermissions('master.manage')
  @Delete(':id')
  @ResponseMessage('Gudang dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.service.remove(id);
    return null;
  }
}
