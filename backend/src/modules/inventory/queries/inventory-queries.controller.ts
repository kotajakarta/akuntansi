import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Paginated } from '../../../common/pagination/paginate';
import { RequirePermissions } from '../../../core/auth/decorators/require-permissions.decorator';
import { ListBalancesQuery, ListLowStockQuery, ListMovementsQuery } from './dto/inventory-queries.dto';
import { InventoryQueriesService, type BalanceView, type LowStockRow, type MovementView } from './inventory-queries.service';

@ApiTags('inventory')
@ApiBearerAuth()
@Controller('inventory')
export class InventoryQueriesController {
  constructor(private readonly queries: InventoryQueriesService) {}

  @RequirePermissions('inventory.read')
  @Get('balances')
  balances(@Query() query: ListBalancesQuery): Promise<Paginated<BalanceView>> {
    return this.queries.balances(query);
  }

  @RequirePermissions('inventory.read')
  @Get('movements')
  movements(@Query() query: ListMovementsQuery): Promise<Paginated<MovementView>> {
    return this.queries.movements(query);
  }

  @RequirePermissions('inventory.read')
  @Get('low-stock')
  lowStock(@Query() query: ListLowStockQuery): Promise<Paginated<LowStockRow>> {
    return this.queries.lowStock(query);
  }
}
