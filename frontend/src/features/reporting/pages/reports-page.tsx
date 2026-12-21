import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Download, FileSpreadsheet, Scale, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/layout/page-header';
import { FormField, PermissionGate } from '@/components/shared/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge, Card, Skeleton } from '@/components/ui/primitives';
import { ApiError, apiDownloadCsv, apiGet } from '@/lib/api-client';
import { formatCurrency } from '@/lib/format';
import { hasPermission } from '@/lib/permissions';
import { useAuthStore } from '@/stores/auth.store';

interface TrialBalanceRow {
  accountId: string;
  code: string;
  name: string;
  type: string;
  normalBalance: string;
  debit: string;
  credit: string;
  balance: string;
}

interface TrialBalanceReport {
  rows: TrialBalanceRow[];
  totalDebit: string;
  totalCredit: string;
}

export default function ReportsPage(): ReactNode {
  const roles = useAuthStore((s) => s.user?.roles);
  const canReadFinance = hasPermission(roles, 'finance.read');

  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [downloading, setDownloading] = useState<string | null>(null);

  const tbQuery = useQuery({
    queryKey: ['reporting', 'trial-balance', from, to],
    enabled: canReadFinance,
    queryFn: async ({ signal }) =>
      (
        await apiGet<TrialBalanceReport>(
          '/reporting/trial-balance',
          { from: from || undefined, to: to || undefined },
          signal,
        )
      ).data,
  });

  const handleDownload = async (key: string, path: string, filename: string, withDate: boolean): Promise<void> => {
    setDownloading(key);
    try {
      await apiDownloadCsv(path, filename, withDate ? { from: from || undefined, to: to || undefined } : undefined);
      toast.success(`${filename} berhasil diunduh`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal mengunduh file CSV');
    } finally {
      setDownloading(null);
    }
  };

  const isBalanced =
    tbQuery.data !== undefined && Math.abs(Number(tbQuery.data.totalDebit) - Number(tbQuery.data.totalCredit)) < 0.005;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pusat Laporan & Export"
        description="Unduh laporan CSV siap olah Excel/Coretax dan pantau Neraca Saldo (Trial Balance) secara real-time."
      />

      {/* Filter Periode */}
      <Card className="p-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <FormField id="rep-from" label="Dari Tanggal">
            <Input id="rep-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </FormField>
          <FormField id="rep-to" label="Sampai Tanggal">
            <Input id="rep-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </FormField>
          <div className="flex items-end">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setFrom('');
                setTo('');
              }}
            >
              Reset Periode
            </Button>
          </div>
        </div>
      </Card>

      {/* Kartu Export CSV */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <PermissionGate permission="inventory.read">
          <Card className="flex flex-col justify-between p-4">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-fg">
                <FileSpreadsheet className="h-4 w-4 text-primary" />
                Laporan Stok
              </div>
              <p className="mt-1 text-xs text-fg-muted">Saldo fisik, reservasi, tersedia, HPP, dan valuasi per gudang.</p>
            </div>
            <Button
              className="mt-4 w-full"
              size="sm"
              variant="secondary"
              loading={downloading === 'stock'}
              onClick={() => handleDownload('stock', '/reporting/exports/stock.csv', 'laporan-stok.csv', false)}
            >
              <Download className="h-4 w-4" />
              Unduh CSV Stok
            </Button>
          </Card>
        </PermissionGate>

        <PermissionGate permission="sales.read">
          <Card className="flex flex-col justify-between p-4">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-fg">
                <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                Laporan Penjualan
              </div>
              <p className="mt-1 text-xs text-fg-muted">Daftar invoice penjualan diposting beserta DPP, PPN, dan status bayar.</p>
            </div>
            <Button
              className="mt-4 w-full"
              size="sm"
              variant="secondary"
              loading={downloading === 'sales'}
              onClick={() => handleDownload('sales', '/reporting/exports/sales.csv', 'laporan-penjualan.csv', true)}
            >
              <Download className="h-4 w-4" />
              Unduh CSV Penjualan
            </Button>
          </Card>
        </PermissionGate>

        <PermissionGate permission="purchasing.read">
          <Card className="flex flex-col justify-between p-4">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-fg">
                <FileSpreadsheet className="h-4 w-4 text-amber-600" />
                Laporan Pembelian
              </div>
              <p className="mt-1 text-xs text-fg-muted">Daftar tagihan supplier diposting beserta nilai PPN masukan.</p>
            </div>
            <Button
              className="mt-4 w-full"
              size="sm"
              variant="secondary"
              loading={downloading === 'purchases'}
              onClick={() => handleDownload('purchases', '/reporting/exports/purchases.csv', 'laporan-pembelian.csv', true)}
            >
              <Download className="h-4 w-4" />
              Unduh CSV Pembelian
            </Button>
          </Card>
        </PermissionGate>

        <PermissionGate permission="finance.read">
          <Card className="flex flex-col justify-between p-4">
            <div>
              <div className="flex items-center gap-2 text-sm font-semibold text-fg">
                <FileSpreadsheet className="h-4 w-4 text-blue-600" />
                Export Coretax (PPN)
              </div>
              <p className="mt-1 text-xs text-fg-muted">Format Faktur Pajak Keluaran siap impor ke DJP Coretax.</p>
            </div>
            <Button
              className="mt-4 w-full"
              size="sm"
              variant="secondary"
              loading={downloading === 'coretax'}
              onClick={() => handleDownload('coretax', '/reporting/exports/coretax.csv', 'coretax-keluaran.csv', true)}
            >
              <Download className="h-4 w-4" />
              Unduh CSV Coretax
            </Button>
          </Card>
        </PermissionGate>
      </div>

      {/* Neraca Saldo */}
      {canReadFinance && (
        <Card className="p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-primary" />
              <h2 className="text-sm font-semibold text-fg">Neraca Saldo (Trial Balance)</h2>
            </div>
            {tbQuery.data && (
              <Badge variant={isBalanced ? 'success' : 'destructive'}>
                {isBalanced ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" /> Seimbang (Balanced)
                  </>
                ) : (
                  <>
                    <AlertCircle className="h-3.5 w-3.5" /> Tidak Seimbang
                  </>
                )}
              </Badge>
            )}
          </div>

          {tbQuery.isLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : (tbQuery.data?.rows ?? []).length === 0 ? (
            <p className="py-10 text-center text-xs text-fg-muted">Belum ada jurnal diposting pada periode ini.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-surface-subtle text-fg-muted">
                    <th className="px-3 py-2">Kode</th>
                    <th className="px-3 py-2">Nama Akun</th>
                    <th className="px-3 py-2">Tipe</th>
                    <th className="px-3 py-2 text-right">Debit</th>
                    <th className="px-3 py-2 text-right">Kredit</th>
                    <th className="px-3 py-2 text-right">Saldo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {(tbQuery.data?.rows ?? []).map((row) => (
                    <tr key={row.accountId}>
                      <td className="px-3 py-2 font-mono font-medium">{row.code}</td>
                      <td className="px-3 py-2">{row.name}</td>
                      <td className="px-3 py-2 text-fg-muted">{row.type}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatCurrency(row.debit)}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatCurrency(row.credit)}</td>
                      <td className="px-3 py-2 text-right font-mono font-medium">{formatCurrency(row.balance)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-border bg-surface-subtle font-semibold">
                    <td colSpan={3} className="px-3 py-2.5 text-right">
                      TOTAL
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">{formatCurrency(tbQuery.data?.totalDebit ?? '0')}</td>
                    <td className="px-3 py-2.5 text-right font-mono">{formatCurrency(tbQuery.data?.totalCredit ?? '0')}</td>
                    <td className="px-3 py-2.5" />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
