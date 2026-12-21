import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertTriangle, Download, History, Package } from 'lucide-react';
import { toast } from 'sonner';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableToolbar, useListParams } from '@/components/data-table/data-table-toolbar';
import { PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { Badge, Card } from '@/components/ui/primitives';
import { ApiError, apiDownloadCsv, apiList } from '@/lib/api-client';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import { TranslatedText } from '@/components/shared/translated-text';

interface BalanceItem {
  id: string;
  productId: string;
  warehouseId: string;
  qtyOnHand: string;
  qtyReserved: string;
  qtyAvailable: string;
  product: { sku: string; name: string; avgCost: string; baseUom: { code: string } };
  warehouse: { code: string; name: string };
}

interface MovementItem {
  id: string;
  movementDate: string;
  type: string;
  refType: string;
  refNumber: string;
  qtyChange: string;
  unitCost: string;
  qtyOnHandAfter: string;
  avgCostAfter: string;
  warehouse: { code: string; name: string };
}

interface LowStockItem {
  productId: string;
  sku: string;
  name: string;
  minStock: string;
  qtyAvailable: string;
}

interface WarehouseOption {
  id: string;
  code: string;
  name: string;
}

interface ProductOption {
  id: string;
  sku: string;
  name: string;
}

type TabKey = 'balances' | 'movements' | 'low-stock';

const MOVEMENT_BADGE: Record<string, 'success' | 'destructive' | 'info' | 'warning' | 'neutral'> = {
  RECEIPT: 'success',
  TRANSFER_IN: 'info',
  RETURN_IN: 'success',
  ADJUSTMENT_IN: 'success',
  DELIVERY: 'destructive',
  TRANSFER_OUT: 'warning',
  ADJUSTMENT_OUT: 'destructive',
};

export default function InventoryBalancesPage(): ReactNode {
  const { t, bi } = useT();
  const [tab, setTab] = useState<TabKey>('balances');
  const [exporting, setExporting] = useState(false);

  // State khusus Kartu Stok
  const [selectedProductId, setSelectedProductId] = useState('');
  const [movWarehouseId, setMovWarehouseId] = useState('');
  const [movFrom, setMovFrom] = useState('');
  const [movTo, setMovTo] = useState('');
  const [movPage, setMovPage] = useState(1);

  const lp = useListParams({ sortBy: 'sku', sortOrder: 'asc' });
  const warehouseFilter = lp.get('warehouseId');
  const nonZeroFilter = lp.get('nonZero') === 'true';

  const warehousesQuery = useQuery({
    queryKey: ['warehouses', 'options'],
    queryFn: () => apiList<WarehouseOption>('/warehouses', { limit: 100, isActive: true }),
    staleTime: 60_000,
  });

  const productsQuery = useQuery({
    queryKey: ['products', 'options-inventory'],
    queryFn: () => apiList<ProductOption>('/products', { limit: 100, isActive: true }),
    staleTime: 60_000,
  });

  const balancesQuery = useQuery({
    queryKey: ['inventory', 'balances', lp.page, lp.limit, lp.search, lp.sortBy, lp.sortOrder, warehouseFilter, nonZeroFilter],
    enabled: tab === 'balances',
    queryFn: ({ signal }) =>
      apiList<BalanceItem>(
        '/inventory/balances',
        {
          page: lp.page,
          limit: lp.limit,
          search: lp.search || undefined,
          sortBy: lp.sortBy || 'sku',
          sortOrder: lp.sortOrder,
          warehouseId: warehouseFilter || undefined,
          nonZero: nonZeroFilter ? true : undefined,
        },
        signal,
      ),
  });

  const movementsQuery = useQuery({
    queryKey: ['inventory', 'movements', selectedProductId, movWarehouseId, movFrom, movTo, movPage],
    enabled: tab === 'movements' && Boolean(selectedProductId),
    queryFn: ({ signal }) =>
      apiList<MovementItem>(
        '/inventory/movements',
        {
          productId: selectedProductId,
          warehouseId: movWarehouseId || undefined,
          from: movFrom || undefined,
          to: movTo || undefined,
          page: movPage,
          limit: 25,
          sortOrder: 'desc',
        },
        signal,
      ),
  });

  const lowStockQuery = useQuery({
    queryKey: ['inventory', 'low-stock', lp.page, lp.limit, lp.search],
    enabled: tab === 'low-stock',
    queryFn: ({ signal }) =>
      apiList<LowStockItem>(
        '/inventory/low-stock',
        {
          page: lp.page,
          limit: lp.limit,
          search: lp.search || undefined,
        },
        signal,
      ),
  });

  const handleExportCsv = async (): Promise<void> => {
    setExporting(true);
    try {
      await apiDownloadCsv('/reporting/exports/stock.csv', 'laporan-stok.csv');
      toast.success(bi('Laporan stok berhasil diunduh', 'Stock report downloaded'));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : bi('Gagal mengunduh CSV stok', 'Failed to download stock CSV'));
    } finally {
      setExporting(false);
    }
  };

  const balanceColumns: ColumnDef<BalanceItem>[] = [
    {
      accessorKey: 'product.sku',
      header: 'SKU',
      cell: ({ row }) => <span className="font-mono text-xs font-medium">{row.original.product.sku}</span>,
    },
    {
      accessorKey: 'product.name',
      header: t('common.product'),
      cell: ({ row }) => (
        <div>
          <p className="font-medium text-text-primary">
            <TranslatedText text={row.original.product.name} />
          </p>
          <p className="text-xs text-text-muted">
            {t('common.unit')}: {row.original.product.baseUom.code}
          </p>
        </div>
      ),
    },
    {
      accessorKey: 'warehouse.name',
      header: t('common.warehouse'),
      cell: ({ row }) => (
        <span className="text-sm">
          {row.original.warehouse.code} — {row.original.warehouse.name}
        </span>
      ),
    },
    {
      accessorKey: 'qtyOnHand',
      header: t('inv.balances.onHand'),
      meta: { align: 'right' },
      cell: ({ row }) => <span className="font-mono">{formatNumber(row.original.qtyOnHand)}</span>,
    },
    {
      accessorKey: 'qtyReserved',
      header: t('inv.balances.reserved'),
      meta: { align: 'right' },
      cell: ({ row }) => <span className="font-mono text-text-muted">{formatNumber(row.original.qtyReserved)}</span>,
    },
    {
      accessorKey: 'qtyAvailable',
      header: t('inv.balances.available'),
      meta: { align: 'right' },
      cell: ({ row }) => <span className="font-mono font-semibold text-text-primary">{formatNumber(row.original.qtyAvailable)}</span>,
    },
    {
      id: 'avgCost',
      header: t('inv.balances.avgCost'),
      meta: { align: 'right' },
      cell: ({ row }) => <span className="font-mono">{formatCurrency(row.original.product.avgCost)}</span>,
    },
    {
      id: 'valuation',
      header: t('inv.balances.valuation'),
      meta: { align: 'right' },
      cell: ({ row }) => {
        const val = Number(row.original.qtyOnHand) * Number(row.original.product.avgCost);
        return <span className="font-mono font-medium">{formatCurrency(val)}</span>;
      },
    },
    {
      id: 'card',
      header: '',
      meta: { align: 'right' },
      cell: ({ row }) => (
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setSelectedProductId(row.original.productId);
            setMovWarehouseId(row.original.warehouseId);
            setMovPage(1);
            setTab('movements');
          }}
        >
          {t('inv.balances.tabMovements')}
        </Button>
      ),
    },
  ];

  const movementColumns: ColumnDef<MovementItem>[] = [
    {
      accessorKey: 'movementDate',
      header: t('common.date'),
      cell: ({ row }) => formatDate(row.original.movementDate),
    },
    {
      accessorKey: 'warehouse.code',
      header: t('common.warehouse'),
      cell: ({ row }) => `${row.original.warehouse.code} — ${row.original.warehouse.name}`,
    },
    {
      accessorKey: 'type',
      header: bi('Tipe', 'Type'),
      cell: ({ row }) => (
        <Badge variant={MOVEMENT_BADGE[row.original.type] ?? 'neutral'}>{row.original.type}</Badge>
      ),
    },
    {
      accessorKey: 'refNumber',
      header: bi('Referensi', 'Reference'),
      cell: ({ row }) => (
        <span className="font-mono text-xs">
          {row.original.refType} · {row.original.refNumber}
        </span>
      ),
    },
    {
      accessorKey: 'qtyChange',
      header: bi('Perubahan', 'Change'),
      meta: { align: 'right' },
      cell: ({ row }) => {
        const n = Number(row.original.qtyChange);
        return (
          <span className={`font-mono font-medium ${n >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}`}>
            {n >= 0 ? `+${formatNumber(n)}` : formatNumber(n)}
          </span>
        );
      },
    },
    {
      accessorKey: 'qtyOnHandAfter',
      header: bi('Saldo Akhir', 'Ending Balance'),
      meta: { align: 'right' },
      cell: ({ row }) => <span className="font-mono">{formatNumber(row.original.qtyOnHandAfter)}</span>,
    },
    {
      accessorKey: 'avgCostAfter',
      header: bi('HPP Akhir', 'Ending Avg Cost'),
      meta: { align: 'right' },
      cell: ({ row }) => <span className="font-mono">{formatCurrency(row.original.avgCostAfter)}</span>,
    },
  ];

  const lowStockColumns: ColumnDef<LowStockItem>[] = [
    {
      accessorKey: 'sku',
      header: 'SKU',
      cell: ({ row }) => <span className="font-mono text-xs font-medium">{row.original.sku}</span>,
    },
    {
      accessorKey: 'name',
      header: t('common.product'),
      cell: ({ row }) => <TranslatedText text={row.original.name} />,
    },
    {
      accessorKey: 'qtyAvailable',
      header: bi('Stok Tersedia', 'Available Stock'),
      meta: { align: 'right' },
      cell: ({ row }) => (
        <span className="font-mono font-semibold text-red-600 dark:text-red-400">{formatNumber(row.original.qtyAvailable)}</span>
      ),
    },
    {
      accessorKey: 'minStock',
      header: bi('Min. Stok', 'Min. Stock'),
      meta: { align: 'right' },
      cell: ({ row }) => <span className="font-mono">{formatNumber(row.original.minStock)}</span>,
    },
    {
      id: 'deficit',
      header: bi('Kekurangan', 'Deficit'),
      meta: { align: 'right' },
      cell: ({ row }) => {
        const deficit = Math.max(0, Number(row.original.minStock) - Number(row.original.qtyAvailable));
        return <Badge variant="destructive">-{formatNumber(deficit)}</Badge>;
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('inv.balances.title')}
        description={t('inv.balances.desc')}
        actions={
          <Button variant="secondary" onClick={handleExportCsv} loading={exporting}>
            <Download className="h-4 w-4" />
            {t('common.exportCsv')}
          </Button>
        }
      />

      <div className="flex flex-wrap gap-2 border-b border-border pb-3">
        <Button variant={tab === 'balances' ? 'primary' : 'ghost'} size="sm" onClick={() => setTab('balances')}>
          <Package className="h-4 w-4" />
          {t('inv.balances.tabBalances')}
        </Button>
        <Button variant={tab === 'movements' ? 'primary' : 'ghost'} size="sm" onClick={() => setTab('movements')}>
          <History className="h-4 w-4" />
          {t('inv.balances.tabMovements')}
        </Button>
        <Button variant={tab === 'low-stock' ? 'primary' : 'ghost'} size="sm" onClick={() => setTab('low-stock')}>
          <AlertTriangle className="h-4 w-4" />
          {t('inv.balances.tabLowStock')}
        </Button>
      </div>

      {tab === 'balances' && (
        <div className="space-y-4">
          <DataTableToolbar
            searchValue={lp.search}
            onSearchChange={(v) => lp.setParam('search', v)}
            searchPlaceholder={bi('Cari SKU atau nama produk...', 'Search SKU or product name...')}
            hasActiveFilter={lp.hasActiveFilter}
            onReset={lp.resetAll}
          >
            <Select
              aria-label="Filter gudang"
              className="w-52"
              value={warehouseFilter}
              onChange={(e) => lp.setParam('warehouseId', e.target.value)}
            >
              <option value="">{t('common.allWarehouses')}</option>
              {(warehousesQuery.data?.items ?? []).map((w) => (
                <option key={w.id} value={w.id}>
                  {w.code} — {w.name}
                </option>
              ))}
            </Select>
            <label className="inline-flex items-center gap-2 text-sm text-fg">
              <Checkbox
                checked={nonZeroFilter}
                onChange={(e) => lp.setParam('nonZero', e.target.checked ? 'true' : null)}
              />
              <span>{t('inv.balances.onlyNonZero')}</span>
            </label>
          </DataTableToolbar>

          <DataTable
            label={t('inv.balances.tabBalances')}
            columns={balanceColumns}
            data={balancesQuery.data?.items ?? []}
            meta={balancesQuery.data?.meta}
            isLoading={balancesQuery.isLoading}
            onPageChange={lp.setPage}
            hasActiveFilter={lp.hasActiveFilter}
            onResetFilter={lp.resetAll}
            emptyTitle={bi('Belum ada saldo stok', 'No stock balances yet')}
            emptyDescription={bi('Saldo stok akan muncul setelah penerimaan barang atau penyesuaian stok diposting.', 'Stock balances will appear after goods receipts or adjustments are posted.')}
          />
        </div>
      )}

      {tab === 'movements' && (
        <div className="space-y-4">
          <Card className="p-4">
            <div className="grid gap-3 md:grid-cols-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">{t('common.product')} *</label>
                <Select
                  value={selectedProductId}
                  onChange={(e) => {
                    setSelectedProductId(e.target.value);
                    setMovPage(1);
                  }}
                >
                  <option value="">{t('common.selectProduct')}</option>
                  {(productsQuery.data?.items ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.sku} — {p.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">{t('common.warehouse')}</label>
                <Select
                  value={movWarehouseId}
                  onChange={(e) => {
                    setMovWarehouseId(e.target.value);
                    setMovPage(1);
                  }}
                >
                  <option value="">{t('common.allWarehouses')}</option>
                  {(warehousesQuery.data?.items ?? []).map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">{t('common.fromDate')}</label>
                <Input type="date" value={movFrom} onChange={(e) => setMovFrom(e.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-text-secondary">{t('common.toDate')}</label>
                <Input type="date" value={movTo} onChange={(e) => setMovTo(e.target.value)} />
              </div>
            </div>
          </Card>

          {!selectedProductId ? (
            <Card className="p-8 text-center text-sm text-text-muted">
              {t('inv.balances.selectProductHint')}
            </Card>
          ) : (
            <DataTable
              label={t('inv.balances.tabMovements')}
              columns={movementColumns}
              data={movementsQuery.data?.items ?? []}
              meta={movementsQuery.data?.meta}
              isLoading={movementsQuery.isLoading}
              onPageChange={setMovPage}
              emptyTitle={bi('Belum ada mutasi stok', 'No stock movements yet')}
              emptyDescription={bi('Tidak ditemukan transaksi mutasi pada filter yang dipilih.', 'No movement records match the selected filters.')}
            />
          )}
        </div>
      )}

      {tab === 'low-stock' && (
        <div className="space-y-4">
          <DataTableToolbar
            searchValue={lp.search}
            onSearchChange={(v) => lp.setParam('search', v)}
            searchPlaceholder={bi('Cari SKU atau produk...', 'Search SKU or product...')}
            hasActiveFilter={lp.hasActiveFilter}
            onReset={lp.resetAll}
          />
          <DataTable
            label={t('inv.balances.tabLowStock')}
            columns={lowStockColumns}
            data={lowStockQuery.data?.items ?? []}
            meta={lowStockQuery.data?.meta}
            isLoading={lowStockQuery.isLoading}
            onPageChange={lp.setPage}
            hasActiveFilter={lp.hasActiveFilter}
            onResetFilter={lp.resetAll}
            emptyTitle={bi('Semua stok aman', 'All stock levels are healthy')}
            emptyDescription={bi('Tidak ada produk yang berada di bawah batas stok minimum.', 'No products are below minimum stock level.')}
          />
        </div>
      )}
    </div>
  );
}
