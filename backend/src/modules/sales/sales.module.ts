import { Module } from '@nestjs/common';
import { MasterDataModule } from '../master-data/master-data.module';
import { DeliveryOrdersController } from './delivery-orders/delivery-orders.controller';
import { DeliveryOrdersService } from './delivery-orders/delivery-orders.service';
import { SalesOrdersController } from './sales-orders/sales-orders.controller';
import { SalesOrdersService } from './sales-orders/sales-orders.service';

@Module({
  imports: [MasterDataModule],
  controllers: [SalesOrdersController, DeliveryOrdersController],
  providers: [SalesOrdersService, DeliveryOrdersService],
  exports: [SalesOrdersService, DeliveryOrdersService],
})
export class SalesModule {}
