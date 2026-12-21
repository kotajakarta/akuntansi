import { Module } from '@nestjs/common';
import { MasterDataModule } from '../master-data/master-data.module';
import { DeliveryOrdersController } from './delivery-orders/delivery-orders.controller';
import { DeliveryOrdersService } from './delivery-orders/delivery-orders.service';
import { SalesInvoicesController } from './sales-invoices/sales-invoices.controller';
import { SalesInvoicesService } from './sales-invoices/sales-invoices.service';
import { SalesOrdersController } from './sales-orders/sales-orders.controller';
import { SalesOrdersService } from './sales-orders/sales-orders.service';
import { SalesReturnsController } from './sales-returns/sales-returns.controller';
import { SalesReturnsService } from './sales-returns/sales-returns.service';

@Module({
  imports: [MasterDataModule],
  controllers: [SalesOrdersController, DeliveryOrdersController, SalesInvoicesController, SalesReturnsController],
  providers: [SalesOrdersService, DeliveryOrdersService, SalesInvoicesService, SalesReturnsService],
  exports: [SalesOrdersService, DeliveryOrdersService, SalesInvoicesService, SalesReturnsService],
})
export class SalesModule {}
