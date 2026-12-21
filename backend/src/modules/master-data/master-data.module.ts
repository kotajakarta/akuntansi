import { Module } from '@nestjs/common';
import { CategoriesController } from './categories/categories.controller';
import { CategoriesService } from './categories/categories.service';
import { CustomersController } from './partners/customers.controller';
import { CustomersService } from './partners/customers.service';
import { SuppliersController } from './partners/suppliers.controller';
import { SuppliersService } from './partners/suppliers.service';
import { PriceListsController } from './pricing/price-lists.controller';
import { PriceListsService } from './pricing/price-lists.service';
import { PricingController } from './pricing/pricing.controller';
import { PricingService } from './pricing/pricing.service';
import { ProductsController } from './products/products.controller';
import { ProductsService } from './products/products.service';
import { TaxRatesController } from './tax-rates/tax-rates.controller';
import { TaxRatesService } from './tax-rates/tax-rates.service';
import { UomsController } from './uoms/uoms.controller';
import { UomsService } from './uoms/uoms.service';
import { WarehousesController } from './warehouses/warehouses.controller';
import { WarehousesService } from './warehouses/warehouses.service';

@Module({
  controllers: [CategoriesController, UomsController, WarehousesController, TaxRatesController, ProductsController, SuppliersController, CustomersController, PriceListsController, PricingController],
  providers: [CategoriesService, UomsService, WarehousesService, TaxRatesService, ProductsService, SuppliersService, CustomersService, PriceListsService, PricingService],
  exports: [WarehousesService, ProductsService, PricingService],
})
export class MasterDataModule {}
