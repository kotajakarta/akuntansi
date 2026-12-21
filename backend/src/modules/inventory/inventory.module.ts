import { Global, Module } from '@nestjs/common';
import { StockEngine } from './engine/stock-engine.service';

@Global()
@Module({
  providers: [StockEngine],
  exports: [StockEngine],
})
export class InventoryModule {}
