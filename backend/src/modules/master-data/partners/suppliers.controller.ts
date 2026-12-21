import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import type { Supplier } from '../../../generated/prisma/client';
import { CreateSupplierDto, ListPartnersQuery, UpdateSupplierDto } from './dto/partner.dto';
import { SuppliersService } from './suppliers.service';

@ApiTags('suppliers')
@ApiBearerAuth()
@Controller('suppliers')
export class SuppliersController {
  constructor(private readonly service: SuppliersService) {}

  @RequirePermissions('master.read')
  @Get()
  list(@Query() query: ListPartnersQuery): Promise<Paginated<Supplier>> {
    return this.service.list(query);
  }

  @RequirePermissions('master.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<Supplier> {
    return this.service.findOne(id);
  }

  @RequirePermissions('suppliers.manage')
  @Post()
  @ResponseMessage('Supplier dibuat')
  create(@Body() dto: CreateSupplierDto): Promise<Supplier> {
    return this.service.create(dto);
  }

  @RequirePermissions('suppliers.manage')
  @Patch(':id')
  @ResponseMessage('Supplier diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateSupplierDto): Promise<Supplier> {
    return this.service.update(id, dto);
  }

  @RequirePermissions('suppliers.manage')
  @Delete(':id')
  @ResponseMessage('Supplier dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.service.remove(id);
    return null;
  }
}
