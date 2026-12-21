import { Module } from '@nestjs/common';
import { MasterDataModule } from '../master-data/master-data.module';
import { SalesOrdersController } from './sales-orders/sales-orders.controller';
import { SalesOrdersService } from './sales-orders/sales-orders.service';

@Module({
  imports: [MasterDataModule],
  controllers: [SalesOrdersController],
  providers: [SalesOrdersService],
  exports: [SalesOrdersService],
})
export class SalesModule {}
