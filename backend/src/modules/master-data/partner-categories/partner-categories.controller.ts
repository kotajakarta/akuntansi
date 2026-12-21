import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import type { PartnerCategory } from '../../../generated/prisma/client';
import { PartnerCategoriesService } from './partner-categories.service';
import { CreatePartnerCategoryDto, ListPartnerCategoriesQuery, UpdatePartnerCategoryDto } from './dto/partner-category.dto';

@ApiTags('partner-categories')
@ApiBearerAuth()
@Controller('partner-categories')
export class PartnerCategoriesController {
  constructor(private readonly partnerCategories: PartnerCategoriesService) {}

  @RequirePermissions('master.read')
  @Get()
  list(@Query() query: ListPartnerCategoriesQuery): Promise<Paginated<PartnerCategory>> {
    return this.partnerCategories.list(query);
  }

  @RequirePermissions('master.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<PartnerCategory> {
    return this.partnerCategories.findOne(id);
  }

  @RequirePermissions('master.manage')
  @Post()
  @ResponseMessage('Kategori partner dibuat')
  create(@Body() dto: CreatePartnerCategoryDto): Promise<PartnerCategory> {
    return this.partnerCategories.create(dto);
  }

  @RequirePermissions('master.manage')
  @Patch(':id')
  @ResponseMessage('Kategori partner diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePartnerCategoryDto): Promise<PartnerCategory> {
    return this.partnerCategories.update(id, dto);
  }

  @RequirePermissions('master.manage')
  @Delete(':id')
  @ResponseMessage('Kategori partner dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.partnerCategories.remove(id);
    return null;
  }
}
