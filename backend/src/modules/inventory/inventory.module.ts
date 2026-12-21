import { Global, Module } from '@nestjs/common';
import { MasterDataModule } from '../master-data/master-data.module';
import { StockAdjustmentsController } from './adjustments/stock-adjustments.controller';
import { StockAdjustmentsService } from './adjustments/stock-adjustments.service';
import { StockEngine } from './engine/stock-engine.service';
import { InventoryQueriesController } from './queries/inventory-queries.controller';
import { InventoryQueriesService } from './queries/inventory-queries.service';
import { StockTransfersController } from './transfers/stock-transfers.controller';
import { StockTransfersService } from './transfers/stock-transfers.service';

@Global()
@Module({
  imports: [MasterDataModule],
  controllers: [InventoryQueriesController, StockAdjustmentsController, StockTransfersController],
  providers: [StockEngine, InventoryQueriesService, StockAdjustmentsService, StockTransfersService],
  exports: [StockEngine],
})
export class InventoryModule {}
