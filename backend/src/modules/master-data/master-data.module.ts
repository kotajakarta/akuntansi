import { Module } from '@nestjs/common';
import { CategoriesController } from './categories/categories.controller';
import { CategoriesService } from './categories/categories.service';
import { ProductsController } from './products/products.controller';
import { ProductsService } from './products/products.service';
import { TaxRatesController } from './tax-rates/tax-rates.controller';
import { TaxRatesService } from './tax-rates/tax-rates.service';
import { UomsController } from './uoms/uoms.controller';
import { UomsService } from './uoms/uoms.service';
import { WarehousesController } from './warehouses/warehouses.controller';
import { WarehousesService } from './warehouses/warehouses.service';

@Module({
  controllers: [CategoriesController, UomsController, WarehousesController, TaxRatesController, ProductsController],
  providers: [CategoriesService, UomsService, WarehousesService, TaxRatesService, ProductsService],
  exports: [WarehousesService, ProductsService],
})
export class MasterDataModule {}
