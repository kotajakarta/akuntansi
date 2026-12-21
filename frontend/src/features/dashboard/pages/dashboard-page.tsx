import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Boxes,
  Building2,
  ClipboardList,
  Download,
  FileText,
  Package,
  ShoppingCart,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { toast } from 'sonner';
import { PageHeader } from '@/components/layout/page-header';
import { PermissionGate } from '@/components/shared/shared';
import { Button } from '@/components/ui/button';
import { Badge, Card, Skeleton } from '@/components/ui/primitives';
import { ApiError, apiDownloadCsv, apiGet } from '@/lib/api-client';
import { formatCurrency, formatNumber } from '@/lib/format';
import { hasPermission, ROLE_LABELS, type Permission } from '@/lib/permissions';
import { useAuthStore } from '@/stores/auth.store';

type CompanySetting = {
  name: string;
  legalName: string | null;
  city: string | null;
  isPkp: boolean;
  npwp: string | null;
  timezone: string;
};

export type DashboardSummary = {
  totalRevenue: string;
  totalCogs: string;
  grossProfit: string;
  inventoryValuation: string;
  pendingPoCount: number;
  pendingSoCount: number;
  lowStockCount: number;
  lowStockItems: Array<{
    productId: string;
    sku: string;
    name: string;
    minStock: string;
    qtyAvailable: string;
  }>;
  monthlyTrend: Array<{
    month: string;
    label: string;
    sales: string;
    purchases: string;
  }>;
};

type ChartTooltipProps = {
  active?: boolean;
  label?: string;
  payload?: Array<{ name?: string; value?: number; color?: string }>;
};

function StripeChartTooltip({ active, label, payload }: ChartTooltipProps): ReactNode {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2.5 text-xs shadow-[var(--shadow-md)]">
      <p className="mb-1.5 font-semibold text-fg">{label}</p>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div key={entry.name} className="flex items-center justify-between gap-5">
            <span className="inline-flex items-center gap-1.5 text-fg-muted">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color ?? '#635bff' }}
                aria-hidden="true"
              />
              {entry.name}
            </span>
            <span className="font-mono font-semibold text-fg tabular-nums">
              {formatCurrency(Number(entry.value ?? 0))}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

const QUICK_LINKS: { label: string; desc: string; to: string; icon: typeof Package; permission: Permission }[] = [
  { label: 'Purchase Order', desc: 'Pengadaan & persetujuan PO', to: '/purchasing/orders', icon: ShoppingCart, permission: 'purchasing.read' },
  { label: 'Invoice Penjualan', desc: 'Penagihan, PDF & Faktur Pajak', to: '/sales/invoices', icon: FileText, permission: 'sales.read' },
  { label: 'Saldo & Kartu Stok', desc: 'Posisi persediaan & mutasi', to: '/inventory/balances', icon: Boxes, permission: 'inventory.read' },
  { label: 'Pembayaran AP/AR', desc: 'Pelunasan hutang & piutang', to: '/finance/payments', icon: Wallet, permission: 'finance.read' },
  { label: 'Laporan & Export', desc: 'Neraca saldo & export CSV', to: '/reports', icon: BarChart3, permission: 'reporting.read' },
  { label: 'Master Produk', desc: 'SKU, harga jual & multi-satuan', to: '/master/products', icon: Package, permission: 'master.read' },
];

export function DashboardPage(): ReactNode {
  const user = useAuthStore((s) => s.user);
  const canReadReport = hasPermission(user?.roles, 'reporting.read');
  const [exportingStock, setExportingStock] = useState(false);

  const company = useQuery({
    queryKey: ['settings', 'company'],
    queryFn: async () => (await apiGet<CompanySetting>('/settings/company')).data,
  });

  const summary = useQuery({
    queryKey: ['reporting', 'dashboard'],
    enabled: canReadReport,
    queryFn: async () => (await apiGet<DashboardSummary>('/reporting/dashboard')).data,
  });

  const handleExportStock = async (): Promise<void> => {
    setExportingStock(true);
    try {
      await apiDownloadCsv('/reporting/exports/stock.csv', 'laporan-stok.csv');
      toast.success('Laporan stok berhasil diunduh');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal mengunduh CSV stok');
    } finally {
      setExportingStock(false);
    }
  };

  const chartData = (summary.data?.monthlyTrend ?? []).map((p) => ({
    label: p.label,
    Penjualan: Number(p.sales),
    Pembelian: Number(p.purchases),
  }));

  const visibleLinks = QUICK_LINKS.filter((item) => hasPermission(user?.roles, item.permission));
  const lowStockCount = summary.data?.lowStockCount ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Ringkasan Eksekutif"
        description={`Selamat datang kembali, ${user?.fullName ?? 'Pengguna'}. Pantau performa finansial dan persediaan secara real-time.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <PermissionGate permission="inventory.read">
              <Button variant="outline" size="sm" onClick={handleExportStock} loading={exportingStock}>
                <Download className="h-3.5 w-3.5" />
                Export Stok CSV
              </Button>
            </PermissionGate>
            <PermissionGate permission="reporting.read">
              <Link to="/reports">
                <Button size="sm">
                  <BarChart3 className="h-3.5 w-3.5" />
                  Pusat Laporan
                </Button>
              </Link>
            </PermissionGate>
          </div>
        }
      />

      {/* Strip Identitas Perusahaan terintegrasi */}
      {company.data ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-3 shadow-[var(--shadow-xs)]">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-muted text-primary">
              <Building2 className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-sm font-semibold text-fg">{company.data.name}</span>
                <Badge variant={company.data.isPkp ? 'success' : 'neutral'} dot>
                  {company.data.isPkp ? 'PKP' : 'Non-PKP'}
                </Badge>
              </div>
              <p className="truncate text-xs text-fg-muted">
                {[company.data.legalName, company.data.city, company.data.timezone].filter(Boolean).join(' · ')}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {user?.roles.map((role) => (
              <Badge key={role} variant="primary">
                {ROLE_LABELS[role]}
              </Badge>
            ))}
          </div>
        </div>
      ) : null}

      {canReadReport && (
        <>
          {/* 5 KPI Cards gaya Stripe */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {summary.isLoading ? (
              Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-[112px] w-full rounded-xl" />)
            ) : (
              <>
                <Card className="p-5 transition-colors hover:border-border-strong">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-fg-subtle">
                      Total Omzet
                    </span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary-muted text-primary">
                      <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </div>
                  <p className="mt-3 font-mono text-xl font-semibold tracking-[-0.02em] text-fg tabular-nums">
                    {formatCurrency(summary.data?.totalRevenue ?? '0')}
                  </p>
                  <p className="mt-1 text-[11px] text-fg-subtle">Penjualan bersih diposting</p>
                </Card>

                <Card className="p-5 transition-colors hover:border-border-strong">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-fg-subtle">
                      Estimasi Laba Kotor
                    </span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-surface-subtle text-fg-muted">
                      <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </div>
                  <p className="mt-3 font-mono text-xl font-semibold tracking-[-0.02em] text-fg tabular-nums">
                    {formatCurrency(summary.data?.grossProfit ?? '0')}
                  </p>
                  <p className="mt-1 text-[11px] text-fg-subtle tabular-nums">
                    HPP: {formatCurrency(summary.data?.totalCogs ?? '0')}
                  </p>
                </Card>

                <Card className="p-5 transition-colors hover:border-border-strong">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-fg-subtle">
                      Valuasi Aset Stok
                    </span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-surface-subtle text-fg-muted">
                      <Boxes className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </div>
                  <p className="mt-3 font-mono text-xl font-semibold tracking-[-0.02em] text-fg tabular-nums">
                    {formatCurrency(summary.data?.inventoryValuation ?? '0')}
                  </p>
                  <p className="mt-1 text-[11px] text-fg-subtle">Moving average cost</p>
                </Card>

                <Card className="p-5 transition-colors hover:border-border-strong">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-fg-subtle">
                      PO / SO Pending
                    </span>
                    <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-surface-subtle text-fg-muted">
                      <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </div>
                  <p className="mt-3 font-mono text-xl font-semibold tracking-[-0.02em] text-fg tabular-nums">
                    {summary.data?.pendingPoCount ?? 0} PO · {summary.data?.pendingSoCount ?? 0} SO
                  </p>
                  <p className="mt-1 text-[11px] text-fg-subtle">Menunggu proses / pengiriman</p>
                </Card>

                <Card className="p-5 transition-colors hover:border-border-strong">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.05em] text-fg-subtle">
                      Low Stock Alert
                    </span>
                    <span
                      className={
                        lowStockCount > 0
                          ? 'flex h-7 w-7 items-center justify-center rounded-lg bg-destructive-muted text-destructive'
                          : 'flex h-7 w-7 items-center justify-center rounded-lg bg-surface-subtle text-fg-muted'
                      }
                    >
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  </div>
                  <p
                    className={`mt-3 font-mono text-xl font-semibold tracking-[-0.02em] tabular-nums ${
                      lowStockCount > 0 ? 'text-destructive' : 'text-fg'
                    }`}
                  >
                    {lowStockCount} SKU
                  </p>
                  <p className="mt-1 text-[11px] text-fg-subtle">Di bawah batas minimum</p>
                </Card>
              </>
            )}
          </div>

          {/* Chart & Low Stock Panel */}
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="p-6 lg:col-span-2">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold tracking-[-0.01em] text-fg">
                    Tren Penjualan vs Pembelian (6 Bulan Terakhir)
                  </h2>
                  <p className="mt-0.5 text-xs text-fg-muted">
                    Perbandingan omzet faktur penjualan dan tagihan supplier diposting
                  </p>
                </div>
                <div className="flex items-center gap-4 text-xs text-fg-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-[#635bff]" aria-hidden="true" />
                    Penjualan
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-sm bg-slate-400/70" aria-hidden="true" />
                    Pembelian
                  </span>
                </div>
              </div>
              <div className="h-72 w-full">
                {summary.isLoading ? (
                  <Skeleton className="h-full w-full rounded-lg" />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 8, right: 8, left: 4, bottom: 0 }} barGap={6}>
                      <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="var(--border)" />
                      <XAxis
                        dataKey="label"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: 'var(--fg-subtle)' }}
                        dy={6}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fontSize: 11, fill: 'var(--fg-subtle)' }}
                        tickFormatter={(v: number) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}jt` : `${Math.round(v / 1000)}rb`)}
                        width={52}
                      />
                      <Tooltip content={<StripeChartTooltip />} cursor={{ fill: 'var(--surface-subtle)', opacity: 0.6 }} />
                      <Bar dataKey="Penjualan" fill="#635bff" radius={[6, 6, 0, 0]} maxBarSize={32} />
                      <Bar dataKey="Pembelian" fill="#94a3b8" radius={[6, 6, 0, 0]} maxBarSize={32} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </Card>

            <Card className="flex flex-col p-6">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold tracking-[-0.01em] text-fg">Peringatan Stok Minimum</h2>
                  <p className="mt-0.5 text-xs text-fg-muted">Prioritas restock gudang</p>
                </div>
                <Link
                  to="/inventory/balances"
                  className="inline-flex items-center gap-0.5 text-xs font-medium text-primary hover:underline"
                >
                  Semua
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </div>
              {summary.isLoading ? (
                <Skeleton className="h-56 w-full rounded-lg" />
              ) : (summary.data?.lowStockItems ?? []).length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed border-border py-10 text-center">
                  <Boxes className="h-6 w-6 text-fg-subtle" aria-hidden="true" />
                  <p className="mt-2 text-xs font-medium text-fg">Semua stok aman</p>
                  <p className="mt-0.5 text-[11px] text-fg-muted">Tidak ada SKU di bawah batas minimum.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {(summary.data?.lowStockItems ?? []).map((item) => {
                    const avail = Math.max(0, Number(item.qtyAvailable));
                    const min = Math.max(1, Number(item.minStock));
                    const pct = Math.min(100, Math.round((avail / min) * 100));
                    return (
                      <div key={item.productId} className="rounded-lg border border-border/80 bg-surface-subtle/40 p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-mono text-[11px] font-semibold text-fg">{item.sku}</p>
                            <p className="truncate text-xs text-fg-muted">{item.name}</p>
                          </div>
                          <div className="shrink-0 text-right font-mono text-xs tabular-nums">
                            <span className="font-semibold text-destructive">{formatNumber(item.qtyAvailable)}</span>
                            <span className="text-fg-subtle"> / {formatNumber(item.minStock)}</span>
                          </div>
                        </div>
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-hover">
                          <div
                            className={`h-full rounded-full ${pct <= 35 ? 'bg-destructive' : 'bg-warning'}`}
                            style={{ width: `${Math.max(6, pct)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </Card>
          </div>
        </>
      )}

      {/* Akses Cepat Modul */}
      <div>
        <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.06em] text-fg-subtle">Akses Cepat Modul</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visibleLinks.map((item) => {
            const Icon = item.icon;
            return (
              <Link key={item.to} to={item.to} className="group block">
                <Card className="flex items-center justify-between gap-3 p-4 transition-all duration-150 group-hover:border-primary/40 group-hover:shadow-[var(--shadow-md)]">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-surface-subtle text-fg-muted transition-colors group-hover:bg-primary-muted group-hover:text-primary">
                      <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[13px] font-semibold text-fg transition-colors group-hover:text-primary">
                        {item.label}
                      </p>
                      <p className="truncate text-xs text-fg-muted">{item.desc}</p>
                    </div>
                  </div>
                  <ArrowUpRight
                    className="h-4 w-4 shrink-0 text-fg-subtle transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-primary"
                    aria-hidden="true"
                  />
                </Card>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
