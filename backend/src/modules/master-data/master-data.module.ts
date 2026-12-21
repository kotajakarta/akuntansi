import { Module } from '@nestjs/common';
import { CategoriesController } from './categories/categories.controller';
import { CategoriesService } from './categories/categories.service';
import { TaxRatesController } from './tax-rates/tax-rates.controller';
import { TaxRatesService } from './tax-rates/tax-rates.service';
import { UomsController } from './uoms/uoms.controller';
import { UomsService } from './uoms/uoms.service';
import { WarehousesController } from './warehouses/warehouses.controller';
import { WarehousesService } from './warehouses/warehouses.service';

@Module({
  controllers: [CategoriesController, UomsController, WarehousesController, TaxRatesController],
  providers: [CategoriesService, UomsService, WarehousesService, TaxRatesService],
  exports: [WarehousesService],
})
export class MasterDataModule {}
