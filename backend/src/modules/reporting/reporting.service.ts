import { Injectable } from '@nestjs/common';
import { parseDateOnly } from '../../common/validation/date-only';
import { roundMoney } from '../../common/validation/decimal';
import { Prisma } from '../../generated/prisma/client';
import type { AccountType, NormalBalance } from '../../generated/prisma/enums';
import { PrismaService } from '../../core/prisma/prisma.service';
import { toCsv, type CsvValue } from './csv-export';

export type MonthlyTrendPoint = { month: string; label: string; sales: string; purchases: string };

export type DashboardLowStockItem = {
  productId: string;
  sku: string;
  name: string;
  minStock: string;
  qtyAvailable: string;
};

export type DashboardSummary = {
  totalRevenue: string;
  totalCogs: string;
  grossProfit: string;
  inventoryValuation: string;
  pendingPoCount: number;
  pendingSoCount: number;
  lowStockCount: number;
  lowStockItems: DashboardLowStockItem[];
  monthlyTrend: MonthlyTrendPoint[];
};

export type TrialBalanceRow = {
  accountId: string;
  code: string;
  name: string;
  type: AccountType;
  normalBalance: NormalBalance;
  debit: string;
  credit: string;
  balance: string;
};

export type TrialBalanceReport = {
  rows: TrialBalanceRow[];
  totalDebit: string;
  totalCredit: string;
};

const ZERO = new Prisma.Decimal(0);
const ONE_DAY_MS = 86_400_000;
const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function dateFilter(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
  if (!from && !to) return undefined;
  return {
    ...(from ? { gte: parseDateOnly(from) } : {}),
    ...(to ? { lt: new Date(parseDateOnly(to).getTime() + ONE_DAY_MS) } : {}),
  };
}

@Injectable()
export class ReportingService {
  constructor(private readonly prisma: PrismaService) {}

  async dashboard(): Promise<DashboardSummary> {
    const [invAgg, retAgg, doLines, retLines, valuationRows, pendingPoCount, pendingSoCount, lowStockRows] =
      await Promise.all([
        this.prisma.salesInvoice.aggregate({
          where: { status: 'POSTED', deletedAt: null },
          _sum: { subtotal: true, discountTotal: true },
        }),
        this.prisma.salesReturn.aggregate({
          where: { status: 'POSTED', deletedAt: null },
          _sum: { subtotal: true, discountTotal: true },
        }),
        this.prisma.$queryRaw<{ cogs: Prisma.Decimal }[]>`
          SELECT COALESCE(SUM(ROUND(l."base_qty" * l."unit_cost", 2)), 0) AS "cogs"
          FROM "delivery_order_lines" l
          JOIN "delivery_orders" d ON d."id" = l."delivery_order_id"
          WHERE d."status" = 'POSTED' AND d."deleted_at" IS NULL`,
        this.prisma.$queryRaw<{ cogs: Prisma.Decimal }[]>`
          SELECT COALESCE(SUM(ROUND(l."base_qty" * l."unit_cost", 2)), 0) AS "cogs"
          FROM "sales_return_lines" l
          JOIN "sales_returns" r ON r."id" = l."sales_return_id"
          WHERE r."status" = 'POSTED' AND r."deleted_at" IS NULL`,
        this.prisma.$queryRaw<{ val: Prisma.Decimal }[]>`
          SELECT COALESCE(SUM(ROUND(b."qty_on_hand" * p."avg_cost", 2)), 0) AS "val"
          FROM "stock_balances" b
          JOIN "products" p ON p."id" = b."product_id"
          JOIN "warehouses" w ON w."id" = b."warehouse_id"
          WHERE p."deleted_at" IS NULL AND w."deleted_at" IS NULL`,
        this.prisma.purchaseOrder.count({
          where: { deletedAt: null, status: { in: ['DRAFT', 'SUBMITTED', 'APPROVED', 'PARTIALLY_RECEIVED'] } },
        }),
        this.prisma.salesOrder.count({
          where: { deletedAt: null, status: { in: ['DRAFT', 'CONFIRMED', 'PARTIALLY_SHIPPED'] } },
        }),
        this.prisma.$queryRaw<{ product_id: string; sku: string; name: string; min_stock: Prisma.Decimal; available: Prisma.Decimal }[]>`
          SELECT p."id" AS "product_id", p."sku", p."name", p."min_stock",
                 COALESCE(SUM(b."qty_on_hand" - b."qty_reserved"), 0) AS "available"
          FROM "products" p
          LEFT JOIN "stock_balances" b ON b."product_id" = p."id"
            AND EXISTS (
              SELECT 1 FROM "warehouses" w
              WHERE w."id" = b."warehouse_id" AND w."deleted_at" IS NULL AND w."is_active" = true AND w."type" = 'NORMAL'
            )
          WHERE p."deleted_at" IS NULL AND p."is_active" = true AND p."min_stock" > 0
          GROUP BY p."id", p."sku", p."name", p."min_stock"
          HAVING COALESCE(SUM(b."qty_on_hand" - b."qty_reserved"), 0) <= p."min_stock"
          ORDER BY (p."min_stock" - COALESCE(SUM(b."qty_on_hand" - b."qty_reserved"), 0)) DESC, p."sku" ASC`,
      ]);

    const grossSales = (invAgg._sum.subtotal ?? ZERO).sub(invAgg._sum.discountTotal ?? ZERO);
    const netReturns = (retAgg._sum.subtotal ?? ZERO).sub(retAgg._sum.discountTotal ?? ZERO);
    const totalRevenue = roundMoney(grossSales.sub(netReturns));

    const doCogs = new Prisma.Decimal(doLines[0]?.cogs ?? 0);
    const retCogs = new Prisma.Decimal(retLines[0]?.cogs ?? 0);
    const totalCogs = roundMoney(doCogs.sub(retCogs));
    const grossProfit = roundMoney(totalRevenue.sub(totalCogs));
    const inventoryValuation = roundMoney(new Prisma.Decimal(valuationRows[0]?.val ?? 0));

    const monthlyTrend = await this.buildMonthlyTrend();

    return {
      totalRevenue: totalRevenue.toString(),
      totalCogs: totalCogs.toString(),
      grossProfit: grossProfit.toString(),
      inventoryValuation: inventoryValuation.toString(),
      pendingPoCount,
      pendingSoCount,
      lowStockCount: lowStockRows.length,
      lowStockItems: lowStockRows.slice(0, 10).map((r) => ({
        productId: r.product_id,
        sku: r.sku,
        name: r.name,
        minStock: new Prisma.Decimal(r.min_stock).toString(),
        qtyAvailable: new Prisma.Decimal(r.available).toString(),
      })),
      monthlyTrend,
    };
  }

  async trialBalance(from?: string, to?: string): Promise<TrialBalanceReport> {
    const df = dateFilter(from, to);
    const accounts = await this.prisma.account.findMany({
      where: { deletedAt: null, isPostable: true },
      orderBy: { code: 'asc' },
      select: { id: true, code: true, name: true, type: true, normalBalance: true },
    });

    const sums = await this.prisma.journalLine.groupBy({
      by: ['accountId'],
      where: {
        journalEntry: {
          status: 'POSTED',
          deletedAt: null,
          ...(df ? { date: df } : {}),
        },
      },
      _sum: { debit: true, credit: true },
    });
    const byAcc = new Map(sums.map((s) => [s.accountId, { debit: s._sum.debit ?? ZERO, credit: s._sum.credit ?? ZERO }]));

    let totalDebit = ZERO;
    let totalCredit = ZERO;
    const rows: TrialBalanceRow[] = [];

    for (const acc of accounts) {
      const agg = byAcc.get(acc.id);
      if (!agg || (agg.debit.isZero() && agg.credit.isZero())) continue;
      totalDebit = totalDebit.add(agg.debit);
      totalCredit = totalCredit.add(agg.credit);
      const balance = acc.normalBalance === 'DEBIT' ? agg.debit.sub(agg.credit) : agg.credit.sub(agg.debit);
      rows.push({
        accountId: acc.id,
        code: acc.code,
        name: acc.name,
        type: acc.type,
        normalBalance: acc.normalBalance,
        debit: agg.debit.toString(),
        credit: agg.credit.toString(),
        balance: balance.toString(),
      });
    }

    return {
      rows,
      totalDebit: totalDebit.toString(),
      totalCredit: totalCredit.toString(),
    };
  }

  async exportStockCsv(): Promise<string> {
    const balances = await this.prisma.stockBalance.findMany({
      where: { product: { deletedAt: null }, warehouse: { deletedAt: null } },
      include: {
        product: { select: { sku: true, name: true, avgCost: true, baseUom: { select: { code: true } } } },
        warehouse: { select: { code: true, name: true } },
      },
      orderBy: [{ product: { sku: 'asc' } }, { warehouse: { code: 'asc' } }],
    });

    const rows: CsvValue[][] = balances.map((b) => {
      const avail = b.qtyOnHand.sub(b.qtyReserved);
      const valuation = roundMoney(b.qtyOnHand.mul(b.product.avgCost));
      return [
        b.product.sku,
        b.product.name,
        `${b.warehouse.code} - ${b.warehouse.name}`,
        b.product.baseUom.code,
        b.qtyOnHand.toString(),
        b.qtyReserved.toString(),
        avail.toString(),
        b.product.avgCost.toString(),
        valuation.toString(),
      ];
    });
    return toCsv(['SKU', 'Produk', 'Gudang', 'Satuan', 'OnHand', 'Reserved', 'Available', 'HPP', 'Valuasi'], rows);
  }

  async exportSalesCsv(from?: string, to?: string, partnerCategoryId?: string): Promise<string> {
    const invoices = await this.prisma.salesInvoice.findMany({
      where: {
        deletedAt: null,
        ...(dateFilter(from, to) ? { date: dateFilter(from, to) } : {}),
        ...(partnerCategoryId ? { customer: { partnerCategoryId } } : {}),
      },
      include: { customer: { select: { code: true, name: true, partnerCategory: { select: { name: true } } } } },
      orderBy: [{ date: 'desc' }, { number: 'desc' }],
    });

    const rows: CsvValue[][] = invoices.map((inv) => {
      const outstanding = inv.grandTotal.sub(inv.paidAmount).sub(inv.creditedAmount);
      return [
        inv.number,
        inv.date.toISOString().slice(0, 10),
        `${inv.customer.code} - ${inv.customer.name}`,
        inv.customer.partnerCategory?.name ?? '',
        inv.status,
        inv.paymentStatus,
        inv.subtotal.toString(),
        inv.discountTotal.toString(),
        inv.dppTotal.toString(),
        inv.taxTotal.toString(),
        inv.grandTotal.toString(),
        inv.paidAmount.toString(),
        inv.creditedAmount.toString(),
        outstanding.toString(),
      ];
    });
    return toCsv(
      ['Nomor', 'Tanggal', 'Customer', 'Kategori', 'Status', 'StatusBayar', 'Subtotal', 'Diskon', 'DPP', 'PPN', 'GrandTotal', 'Terbayar', 'Retur', 'Sisa'],
      rows,
    );
  }

  async exportPurchasesCsv(from?: string, to?: string, partnerCategoryId?: string): Promise<string> {
    const bills = await this.prisma.supplierBill.findMany({
      where: {
        deletedAt: null,
        ...(dateFilter(from, to) ? { date: dateFilter(from, to) } : {}),
        ...(partnerCategoryId ? { supplier: { partnerCategoryId } } : {}),
      },
      include: { supplier: { select: { code: true, name: true, partnerCategory: { select: { name: true } } } } },
      orderBy: [{ date: 'desc' }, { number: 'desc' }],
    });

    const rows: CsvValue[][] = bills.map((b) => {
      const outstanding = b.grandTotal.sub(b.paidAmount);
      return [
        b.number,
        b.date.toISOString().slice(0, 10),
        `${b.supplier.code} - ${b.supplier.name}`,
        b.supplier.partnerCategory?.name ?? '',
        b.supplierInvoiceNo,
        b.status,
        b.paymentStatus,
        b.subtotal.toString(),
        b.discountTotal.toString(),
        b.dppTotal.toString(),
        b.taxTotal.toString(),
        b.grandTotal.toString(),
        b.paidAmount.toString(),
        outstanding.toString(),
      ];
    });
    return toCsv(
      ['Nomor', 'Tanggal', 'Supplier', 'Kategori', 'NoFakturSupplier', 'Status', 'StatusBayar', 'Subtotal', 'Diskon', 'DPP', 'PPN', 'GrandTotal', 'Terbayar', 'Sisa'],
      rows,
    );
  }

  async exportCoretaxCsv(from?: string, to?: string): Promise<string> {
    const invoices = await this.prisma.salesInvoice.findMany({
      where: { status: 'POSTED', deletedAt: null, ...(dateFilter(from, to) ? { date: dateFilter(from, to) } : {}) },
      include: { customer: { select: { name: true, taxIdType: true, taxIdNumber: true, nitku: true } } },
      orderBy: [{ date: 'asc' }, { number: 'asc' }],
    });

    const rows: CsvValue[][] = invoices.map((inv) => [
      inv.number,
      inv.date.toISOString().slice(0, 10),
      inv.taxInvoiceNo ?? '',
      inv.taxInvoiceDate ? inv.taxInvoiceDate.toISOString().slice(0, 10) : '',
      inv.customer.taxIdType ?? '',
      inv.customer.taxIdNumber ?? '',
      inv.customer.nitku ?? '',
      inv.customer.name,
      inv.dppTotal.toString(),
      inv.taxTotal.toString(),
      inv.grandTotal.toString(),
    ]);
    return toCsv(
      ['NomorInvoice', 'Tanggal', 'NomorFakturPajak', 'TanggalFaktur', 'JenisID', 'NPWP_NIK', 'NITKU', 'NamaPembeli', 'DPP', 'PPN', 'GrandTotal'],
      rows,
    );
  }

  private async buildMonthlyTrend(): Promise<MonthlyTrendPoint[]> {
    const now = new Date();
    const months: { key: string; label: string; start: Date }[] = [];
    for (let i = 5; i >= 0; i -= 1) {
      const dt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const y = dt.getUTCFullYear();
      const m = dt.getUTCMonth();
      months.push({
        key: `${y}-${String(m + 1).padStart(2, '0')}`,
        label: `${MONTH_LABELS[m]} ${y}`,
        start: dt,
      });
    }
    const since = months[0]!.start;

    const [salesRows, purchaseRows] = await Promise.all([
      this.prisma.$queryRaw<{ ym: string; total: Prisma.Decimal }[]>`
        SELECT TO_CHAR("date", 'YYYY-MM') AS "ym", COALESCE(SUM("grand_total"), 0) AS "total"
        FROM "sales_invoices"
        WHERE "status" = 'POSTED' AND "deleted_at" IS NULL AND "date" >= ${since}
        GROUP BY TO_CHAR("date", 'YYYY-MM')`,
      this.prisma.$queryRaw<{ ym: string; total: Prisma.Decimal }[]>`
        SELECT TO_CHAR("date", 'YYYY-MM') AS "ym", COALESCE(SUM("grand_total"), 0) AS "total"
        FROM "supplier_bills"
        WHERE "status" = 'POSTED' AND "deleted_at" IS NULL AND "date" >= ${since}
        GROUP BY TO_CHAR("date", 'YYYY-MM')`,
    ]);

    const salesMap = new Map(salesRows.map((r) => [r.ym, new Prisma.Decimal(r.total).toString()]));
    const purchMap = new Map(purchaseRows.map((r) => [r.ym, new Prisma.Decimal(r.total).toString()]));

    return months.map((m) => ({
      month: m.key,
      label: m.label,
      sales: salesMap.get(m.key) ?? '0',
      purchases: purchMap.get(m.key) ?? '0',
    }));
  }
}
