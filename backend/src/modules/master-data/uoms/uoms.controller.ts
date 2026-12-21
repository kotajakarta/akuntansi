import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import type { Uom } from '../../../generated/prisma/client';
import { CreateUomDto, ListUomsQuery, UpdateUomDto } from './dto/uom.dto';
import { UomsService } from './uoms.service';

@ApiTags('uoms')
@ApiBearerAuth()
@Controller('uoms')
export class UomsController {
  constructor(private readonly service: UomsService) {}

  @RequirePermissions('master.read')
  @Get()
  list(@Query() query: ListUomsQuery): Promise<Paginated<Uom>> {
    return this.service.list(query);
  }

  @RequirePermissions('master.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<Uom> {
    return this.service.findOne(id);
  }

  @RequirePermissions('master.manage')
  @Post()
  @ResponseMessage('Satuan dibuat')
  create(@Body() dto: CreateUomDto): Promise<Uom> {
    return this.service.create(dto);
  }

  @RequirePermissions('master.manage')
  @Patch(':id')
  @ResponseMessage('Satuan diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateUomDto): Promise<Uom> {
    return this.service.update(id, dto);
  }

  @RequirePermissions('master.manage')
  @Delete(':id')
  @ResponseMessage('Satuan dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.service.remove(id);
    return null;
  }
}
