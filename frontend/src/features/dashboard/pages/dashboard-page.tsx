import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  ClipboardList,
  Download,
  FileText,
  Package,
  ShoppingCart,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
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

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Dashboard Eksekutif — ${user?.fullName ?? 'Pengguna'}`}
        description="Ringkasan performa penjualan, laba kotor, valuasi persediaan, dan peringatan stok minimum."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <PermissionGate permission="inventory.read">
              <Button variant="secondary" size="sm" onClick={handleExportStock} loading={exportingStock}>
                <Download className="h-4 w-4" />
                Export Stok CSV
              </Button>
            </PermissionGate>
            <PermissionGate permission="reporting.read">
              <Link to="/reports">
                <Button size="sm">
                  <BarChart3 className="h-4 w-4" />
                  Pusat Laporan
                </Button>
              </Link>
            </PermissionGate>
          </div>
        }
      />

      {canReadReport && (
        <>
          {/* 5 KPI Cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {summary.isLoading ? (
              Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)
            ) : (
              <>
                <Card className="p-4">
                  <div className="flex items-center justify-between text-xs text-fg-muted">
                    <span>Total Omzet</span>
                    <TrendingUp className="h-4 w-4 text-primary" />
                  </div>
                  <p className="mt-2 font-mono text-lg font-bold text-fg">{formatCurrency(summary.data?.totalRevenue ?? '0')}</p>
                  <p className="mt-0.5 text-[11px] text-fg-subtle">Penjualan bersih diposting</p>
                </Card>

                <Card className="p-4">
                  <div className="flex items-center justify-between text-xs text-fg-muted">
                    <span>Estimasi Laba Kotor</span>
                    <Wallet className="h-4 w-4 text-emerald-600" />
                  </div>
                  <p className="mt-2 font-mono text-lg font-bold text-fg">{formatCurrency(summary.data?.grossProfit ?? '0')}</p>
                  <p className="mt-0.5 text-[11px] text-fg-subtle">HPP: {formatCurrency(summary.data?.totalCogs ?? '0')}</p>
                </Card>

                <Card className="p-4">
                  <div className="flex items-center justify-between text-xs text-fg-muted">
                    <span>Valuasi Aset Stok</span>
                    <Boxes className="h-4 w-4 text-blue-600" />
                  </div>
                  <p className="mt-2 font-mono text-lg font-bold text-fg">
                    {formatCurrency(summary.data?.inventoryValuation ?? '0')}
                  </p>
                  <p className="mt-0.5 text-[11px] text-fg-subtle">Moving average cost</p>
                </Card>

                <Card className="p-4">
                  <div className="flex items-center justify-between text-xs text-fg-muted">
                    <span>PO / SO Pending</span>
                    <ClipboardList className="h-4 w-4 text-amber-600" />
                  </div>
                  <p className="mt-2 font-mono text-lg font-bold text-fg">
                    {summary.data?.pendingPoCount ?? 0} PO · {summary.data?.pendingSoCount ?? 0} SO
                  </p>
                  <p className="mt-0.5 text-[11px] text-fg-subtle">Menunggu proses / pengiriman</p>
                </Card>

                <Card className="p-4">
                  <div className="flex items-center justify-between text-xs text-fg-muted">
                    <span>Low Stock Alert</span>
                    <AlertTriangle className="h-4 w-4 text-destructive" />
                  </div>
                  <p className="mt-2 font-mono text-lg font-bold text-destructive">{summary.data?.lowStockCount ?? 0} SKU</p>
                  <p className="mt-0.5 text-[11px] text-fg-subtle">Di bawah batas minimum</p>
                </Card>
              </>
            )}
          </div>

          {/* Chart & Low Stock Table */}
          <div className="grid gap-6 lg:grid-cols-3">
            <Card className="p-5 lg:col-span-2">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-fg">Tren Penjualan vs Pembelian (6 Bulan Terakhir)</h2>
                  <p className="text-xs text-fg-muted">Perbandingan omzet faktur penjualan dan tagihan supplier diposting</p>
                </div>
              </div>
              <div className="h-72 w-full">
                {summary.isLoading ? (
                  <Skeleton className="h-full w-full" />
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 8, right: 12, left: 8, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="label" tick={{ fontSize: 12 }} />
                      <YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => `${Math.round(v / 1000)}rb`} />
                      <Tooltip formatter={(value) => formatCurrency(Number(value ?? 0))} />
                      <Legend />
                      <Bar dataKey="Penjualan" fill="#2563eb" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Pembelian" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </div>
            </Card>

            <Card className="p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-fg">Peringatan Stok Minimum</h2>
                <Link to="/inventory/balances" className="text-xs font-medium text-primary hover:underline">
                  Lihat semua
                </Link>
              </div>
              {summary.isLoading ? (
                <Skeleton className="h-56 w-full" />
              ) : (summary.data?.lowStockItems ?? []).length === 0 ? (
                <p className="py-12 text-center text-xs text-fg-muted">Semua produk berada di atas stok minimum.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-border text-fg-muted">
                        <th className="py-1.5">Produk</th>
                        <th className="py-1.5 text-right">Tersedia</th>
                        <th className="py-1.5 text-right">Min</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(summary.data?.lowStockItems ?? []).map((item) => (
                        <tr key={item.productId} className="border-b border-border/60">
                          <td className="py-2">
                            <p className="font-mono text-[11px] font-medium">{item.sku}</p>
                            <p className="line-clamp-1 text-fg-muted">{item.name}</p>
                          </td>
                          <td className="py-2 text-right font-mono font-semibold text-destructive">
                            {formatNumber(item.qtyAvailable)}
                          </td>
                          <td className="py-2 text-right font-mono">{formatNumber(item.minStock)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        </>
      )}

      {/* Identitas Perusahaan */}
      {company.data ? (
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-fg-subtle">Identitas Perusahaan</p>
              <h2 className="mt-1 text-base font-semibold text-fg">{company.data.name}</h2>
              <p className="text-xs text-fg-muted">
                {[company.data.legalName, company.data.city, company.data.timezone].filter(Boolean).join(' · ')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={company.data.isPkp ? 'success' : 'neutral'}>{company.data.isPkp ? 'PKP' : 'Non-PKP'}</Badge>
              {user?.roles.map((role) => (
                <Badge key={role} variant="primary">
                  {ROLE_LABELS[role]}
                </Badge>
              ))}
            </div>
          </div>
        </Card>
      ) : null}

      {/* Akses Cepat */}
      <div>
        <h2 className="mb-3 text-sm font-semibold text-fg">Akses Cepat Modul</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visibleLinks.map((item) => {
            const Icon = item.icon;
            return (
              <Link key={item.to} to={item.to} className="group block">
                <Card className="flex items-start gap-3 p-4 transition-colors group-hover:border-primary/50 group-hover:bg-surface-hover/30">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary-muted text-primary">
                    <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-fg group-hover:text-primary">{item.label}</p>
                    <p className="mt-0.5 text-xs text-fg-muted">{item.desc}</p>
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
