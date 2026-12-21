import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { ResponseMessage } from '../../../common/http/response-message.decorator';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import { CreateProductDto, ListProductsQuery, ProductUomInputDto, UpdateProductDto, UpdateProductUomDto } from './dto/product.dto';
import type { BarcodeLookup, ProductView } from './product.presenter';
import { ProductsService } from './products.service';

@ApiTags('products')
@ApiBearerAuth()
@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @RequirePermissions('master.read')
  @Get()
  list(@Query() query: ListProductsQuery): Promise<Paginated<ProductView>> {
    return this.products.list(query);
  }

  @RequirePermissions('master.read')
  @Get('by-barcode/:code')
  byBarcode(@Param('code') code: string): Promise<BarcodeLookup> {
    return this.products.findByBarcode(code.slice(0, 50));
  }

  @RequirePermissions('master.read')
  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string): Promise<ProductView> {
    return this.products.findOne(id);
  }

  @RequirePermissions('products.manage')
  @Post()
  @ResponseMessage('Produk dibuat')
  create(@Body() dto: CreateProductDto): Promise<ProductView> {
    return this.products.create(dto);
  }

  @RequirePermissions('products.manage')
  @Patch(':id')
  @ResponseMessage('Produk diperbarui')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateProductDto): Promise<ProductView> {
    return this.products.update(id, dto);
  }

  @RequirePermissions('products.manage')
  @Delete(':id')
  @ResponseMessage('Produk dihapus')
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<null> {
    await this.products.remove(id);
    return null;
  }

  @RequirePermissions('products.manage')
  @Post(':id/uoms')
  @ResponseMessage('Satuan produk ditambahkan')
  addUom(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ProductUomInputDto): Promise<ProductView> {
    return this.products.addUom(id, dto);
  }

  @RequirePermissions('products.manage')
  @Patch(':id/uoms/:uomId')
  @ResponseMessage('Satuan produk diperbarui')
  updateUom(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('uomId', ParseUUIDPipe) uomId: string,
    @Body() dto: UpdateProductUomDto,
  ): Promise<ProductView> {
    return this.products.updateUom(id, uomId, dto);
  }

  @RequirePermissions('products.manage')
  @Delete(':id/uoms/:uomId')
  @ResponseMessage('Satuan produk dihapus')
  removeUom(@Param('id', ParseUUIDPipe) id: string, @Param('uomId', ParseUUIDPipe) uomId: string): Promise<ProductView> {
    return this.products.removeUom(id, uomId);
  }
}
