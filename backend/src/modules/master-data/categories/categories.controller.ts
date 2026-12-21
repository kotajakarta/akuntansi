import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import type { Category } from '../../../generated/prisma/client';
import { CategoriesService } from './categories.service';
import { CreateCategoryDto, ListCategoriesQuery, UpdateCategoryDto } from './dto/category.dto';

@ApiTags('categories')
@ApiBearerAuth()
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @RequirePermissions('master.read')
  @Get()
  list(@Query() query: ListCategoriesQuery): Promise<Paginated<Category>> {
    return this.categories.list(query);
  }

  @RequirePermissions('master.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<Category> {
    return this.categories.findOne(id);
  }

  @RequirePermissions('master.manage')
  @Post()
  @ResponseMessage('Kategori dibuat')
  create(@Body() dto: CreateCategoryDto): Promise<Category> {
    return this.categories.create(dto);
  }

  @RequirePermissions('master.manage')
  @Patch(':id')
  @ResponseMessage('Kategori diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateCategoryDto): Promise<Category> {
    return this.categories.update(id, dto);
  }

  @RequirePermissions('master.manage')
  @Delete(':id')
  @ResponseMessage('Kategori dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.categories.remove(id);
    return null;
  }
}
