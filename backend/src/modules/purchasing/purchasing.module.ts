import { Module } from '@nestjs/common';
import { MasterDataModule } from '../master-data/master-data.module';
import { GoodsReceiptsController } from './goods-receipts/goods-receipts.controller';
import { GoodsReceiptsService } from './goods-receipts/goods-receipts.service';
import { PurchaseOrdersController } from './purchase-orders/purchase-orders.controller';
import { PurchaseOrdersService } from './purchase-orders/purchase-orders.service';
import { SupplierBillsController } from './supplier-bills/supplier-bills.controller';
import { SupplierBillsService } from './supplier-bills/supplier-bills.service';

@Module({
  imports: [MasterDataModule],
  controllers: [PurchaseOrdersController, GoodsReceiptsController, SupplierBillsController],
  providers: [PurchaseOrdersService, GoodsReceiptsService, SupplierBillsService],
  exports: [PurchaseOrdersService, GoodsReceiptsService, SupplierBillsService],
})
export class PurchasingModule {}
