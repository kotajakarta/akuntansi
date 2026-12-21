import { Module } from '@nestjs/common';
import { MasterDataModule } from '../master-data/master-data.module';
import { DeliveryOrdersController } from './delivery-orders/delivery-orders.controller';
import { DeliveryOrdersService } from './delivery-orders/delivery-orders.service';
import { SalesInvoicesController } from './sales-invoices/sales-invoices.controller';
import { SalesInvoicesService } from './sales-invoices/sales-invoices.service';
import { SalesOrdersController } from './sales-orders/sales-orders.controller';
import { SalesOrdersService } from './sales-orders/sales-orders.service';

@Module({
  imports: [MasterDataModule],
  controllers: [SalesOrdersController, DeliveryOrdersController, SalesInvoicesController],
  providers: [SalesOrdersService, DeliveryOrdersService, SalesInvoicesService],
  exports: [SalesOrdersService, DeliveryOrdersService, SalesInvoicesService],
})
export class SalesModule {}
