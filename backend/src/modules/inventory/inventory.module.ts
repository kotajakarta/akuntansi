import { Global, Module } from '@nestjs/common';
import { StockEngine } from './engine/stock-engine.service';
import { InventoryQueriesController } from './queries/inventory-queries.controller';
import { InventoryQueriesService } from './queries/inventory-queries.service';

@Global()
@Module({
  controllers: [InventoryQueriesController],
  providers: [StockEngine, InventoryQueriesService],
  exports: [StockEngine],
})
export class InventoryModule {}
