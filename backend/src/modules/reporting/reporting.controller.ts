import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import type { Response } from 'express';
import { IsDateOnly } from '../../common/validation/date-only';
import { RequirePermissions } from '../../core/auth/decorators/require-permissions.decorator';
import { ReportingService, type DashboardSummary, type TrialBalanceReport } from './reporting.service';

class DateRangeQuery {
  @IsOptional() @IsDateOnly() from?: string;
  @IsOptional() @IsDateOnly() to?: string;
}

class PartnerExportQuery extends DateRangeQuery {
  @IsOptional() @IsUUID() partnerCategoryId?: string;
}

@ApiTags('reporting')
@ApiBearerAuth()
@Controller('reporting')
export class ReportingController {
  constructor(private readonly service: ReportingService) {}

  @RequirePermissions('reporting.read')
  @Get('dashboard')
  dashboard(): Promise<DashboardSummary> {
    return this.service.dashboard();
  }

  @RequirePermissions('finance.read')
  @Get('trial-balance')
  trialBalance(@Query() query: DateRangeQuery): Promise<TrialBalanceReport> {
    return this.service.trialBalance(query.from, query.to);
  }

  @RequirePermissions('inventory.read')
  @Get('exports/stock.csv')
  async exportStock(@Res() res: Response): Promise<void> {
    const csv = await this.service.exportStockCsv();
    this.sendCsv(res, 'laporan-stok.csv', csv);
  }

  @RequirePermissions('sales.read')
  @Get('exports/sales.csv')
  async exportSales(@Query() query: PartnerExportQuery, @Res() res: Response): Promise<void> {
    const csv = await this.service.exportSalesCsv(query.from, query.to, query.partnerCategoryId);
    this.sendCsv(res, 'laporan-penjualan.csv', csv);
  }

  @RequirePermissions('purchasing.read')
  @Get('exports/purchases.csv')
  async exportPurchases(@Query() query: PartnerExportQuery, @Res() res: Response): Promise<void> {
    const csv = await this.service.exportPurchasesCsv(query.from, query.to, query.partnerCategoryId);
    this.sendCsv(res, 'laporan-pembelian.csv', csv);
  }

  @RequirePermissions('finance.read')
  @Get('exports/coretax.csv')
  async exportCoretax(@Query() query: DateRangeQuery, @Res() res: Response): Promise<void> {
    const csv = await this.service.exportCoretaxCsv(query.from, query.to);
    this.sendCsv(res, 'faktur-keluaran-coretax.csv', csv);
  }

  private sendCsv(res: Response, filename: string, content: string): void {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(content);
  }
}
