import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, RotateCcw, Scale } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/layout/page-header';
import { FormField, PermissionGate } from '@/components/shared/shared';
import { TranslatedOption, TranslatedText } from '@/components/shared/translated-text';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { Badge, Card, Skeleton } from '@/components/ui/primitives';
import { ApiError, apiDownloadCsv, apiGet } from '@/lib/api-client';
import { formatCurrency } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import { hasPermission } from '@/lib/permissions';
import { useAuthStore } from '@/stores/auth.store';
import type { PartnerType } from '@/features/master-data/partner-categories/pages/partner-categories-page';
import { usePartnerCategories } from '@/features/master-data/partner-categories/use-partner-categories';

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

/** Pilihan kategori partner (opsional) untuk menyaring ekspor CSV penjualan/pembelian. */
function PartnerCategoryExportFilter({
  id,
  type,
  value,
  onChange,
}: {
  id: string;
  type: PartnerType;
  value: string;
  onChange: (value: string) => void;
}): ReactNode {
  const { bi } = useT();
  const { data } = usePartnerCategories(type);
  return (
    <Select
      id={id}
      aria-label={type === 'CUSTOMER' ? bi('Kategori customer', 'Customer category') : bi('Kategori supplier', 'Supplier category')}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="mt-3"
    >
      <option value="">{bi('Semua Kategori', 'All Categories')}</option>
      {data.map((c) => (
        <TranslatedOption key={c.id} value={c.id} text={c.name} />
      ))}
    </Select>
  );
}

export default function ReportsPage(): ReactNode {
  const { t, bi } = useT();
  const roles = useAuthStore((s) => s.user?.roles);
  const canReadFinance = hasPermission(roles, 'finance.read');

  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [downloading, setDownloading] = useState<string | null>(null);
  const [customerCategory, setCustomerCategory] = useState('');
  const [supplierCategory, setSupplierCategory] = useState('');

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

  const handleDownload = async (
    key: string,
    path: string,
    filename: string,
    withDate: boolean,
    partnerCategoryId?: string,
  ): Promise<void> => {
    setDownloading(key);
    try {
      await apiDownloadCsv(
        path,
        filename,
        withDate ? { from: from || undefined, to: to || undefined, partnerCategoryId: partnerCategoryId || undefined } : undefined,
      );
      toast.success(bi(`${filename} berhasil diunduh`, `${filename} downloaded`));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t('common.errorGeneric'));
    } finally {
      setDownloading(null);
    }
  };

  const isBalanced =
    tbQuery.data !== undefined && Math.abs(Number(tbQuery.data.totalDebit) - Number(tbQuery.data.totalCredit)) < 0.005;

  return (
    <div className="space-y-6">
      <PageHeader title={t('reports.title')} description={t('reports.desc')} />

      {/* Filter Periode */}
      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <FormField id="rep-from" label={t('common.fromDate')} className="w-full sm:w-52">
            <Input id="rep-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </FormField>
          <FormField id="rep-to" label={t('common.toDate')} className="w-full sm:w-52">
            <Input id="rep-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </FormField>
          {(from || to) && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setFrom('');
                setTo('');
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              {t('reports.resetPeriod')}
            </Button>
          )}
        </div>
      </Card>

      {/* Kartu Export CSV */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <PermissionGate permission="inventory.read">
          <Card className="flex flex-col justify-between p-5 transition-colors hover:border-border-strong">
            <div>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary-muted text-primary">
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              </div>
              <h3 className="mt-3 text-sm font-semibold text-fg">{t('reports.stockCardTitle')}</h3>
              <p className="mt-1 text-xs leading-relaxed text-fg-muted">{t('reports.stockCardDesc')}</p>
            </div>
            <Button
              className="mt-4 w-full"
              size="sm"
              variant="outline"
              loading={downloading === 'stock'}
              onClick={() => handleDownload('stock', '/reporting/exports/stock.csv', 'laporan-stok.csv', false)}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {t('reports.stockBtn')}
            </Button>
          </Card>
        </PermissionGate>

        <PermissionGate permission="sales.read">
          <Card className="flex flex-col justify-between p-5 transition-colors hover:border-border-strong">
            <div>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface-subtle text-fg-muted">
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              </div>
              <h3 className="mt-3 text-sm font-semibold text-fg">{t('reports.salesCardTitle')}</h3>
              <p className="mt-1 text-xs leading-relaxed text-fg-muted">{t('reports.salesCardDesc')}</p>
              <PartnerCategoryExportFilter id="rep-sales-category" type="CUSTOMER" value={customerCategory} onChange={setCustomerCategory} />
            </div>
            <Button
              className="mt-4 w-full"
              size="sm"
              variant="outline"
              loading={downloading === 'sales'}
              onClick={() => handleDownload('sales', '/reporting/exports/sales.csv', 'laporan-penjualan.csv', true, customerCategory)}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {t('reports.salesBtn')}
            </Button>
          </Card>
        </PermissionGate>

        <PermissionGate permission="purchasing.read">
          <Card className="flex flex-col justify-between p-5 transition-colors hover:border-border-strong">
            <div>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface-subtle text-fg-muted">
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              </div>
              <h3 className="mt-3 text-sm font-semibold text-fg">{t('reports.purchasesCardTitle')}</h3>
              <p className="mt-1 text-xs leading-relaxed text-fg-muted">{t('reports.purchasesCardDesc')}</p>
              <PartnerCategoryExportFilter id="rep-purchases-category" type="SUPPLIER" value={supplierCategory} onChange={setSupplierCategory} />
            </div>
            <Button
              className="mt-4 w-full"
              size="sm"
              variant="outline"
              loading={downloading === 'purchases'}
              onClick={() => handleDownload('purchases', '/reporting/exports/purchases.csv', 'laporan-pembelian.csv', true, supplierCategory)}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {t('reports.purchasesBtn')}
            </Button>
          </Card>
        </PermissionGate>

        <PermissionGate permission="finance.read">
          <Card className="flex flex-col justify-between p-5 transition-colors hover:border-border-strong">
            <div>
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-surface-subtle text-fg-muted">
                <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
              </div>
              <h3 className="mt-3 text-sm font-semibold text-fg">{t('reports.coretaxCardTitle')}</h3>
              <p className="mt-1 text-xs leading-relaxed text-fg-muted">{t('reports.coretaxCardDesc')}</p>
            </div>
            <Button
              className="mt-4 w-full"
              size="sm"
              variant="outline"
              loading={downloading === 'coretax'}
              onClick={() => handleDownload('coretax', '/reporting/exports/coretax.csv', 'coretax-keluaran.csv', true)}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {t('reports.coretaxBtn')}
            </Button>
          </Card>
        </PermissionGate>
      </div>

      {/* Neraca Saldo */}
      {canReadFinance && (
        <Card className="p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary-muted text-primary">
                <Scale className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-semibold tracking-[-0.01em] text-fg">{t('reports.tbTitle')}</h2>
                <p className="text-xs text-fg-muted">{t('reports.tbDesc')}</p>
              </div>
            </div>
            {tbQuery.data && (
              <Badge variant={isBalanced ? 'success' : 'destructive'} dot>
                {isBalanced ? (
                  <>
                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" /> {t('reports.balanced')}
                  </>
                ) : (
                  <>
                    <AlertCircle className="h-3 w-3" aria-hidden="true" /> {t('reports.unbalanced')}
                  </>
                )}
              </Badge>
            )}
          </div>

          {tbQuery.isLoading ? (
            <Skeleton className="h-64 w-full rounded-lg" />
          ) : (tbQuery.data?.rows ?? []).length === 0 ? (
            <p className="py-10 text-center text-xs text-fg-muted">{t('reports.tbEmpty')}</p>
          ) : (
            <div className="table-wrapper">
              <table className="w-full text-left text-[13px]">
                <thead className="bg-surface-subtle/75 text-[11px] font-semibold uppercase tracking-[0.05em] text-fg-subtle">
                  <tr>
                    <th className="border-b border-border px-4 py-2.5">{t('common.code')}</th>
                    <th className="border-b border-border px-4 py-2.5">{t('reports.accountName')}</th>
                    <th className="border-b border-border px-4 py-2.5">{t('reports.type')}</th>
                    <th className="border-b border-border px-4 py-2.5 text-right">{t('reports.debit')}</th>
                    <th className="border-b border-border px-4 py-2.5 text-right">{t('reports.credit')}</th>
                    <th className="border-b border-border px-4 py-2.5 text-right">{t('reports.balance')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {(tbQuery.data?.rows ?? []).map((row) => (
                    <tr key={row.accountId} className="transition-colors hover:bg-surface-subtle/60">
                      <td className="px-4 py-2.5 font-mono text-xs font-medium text-fg">{row.code}</td>
                      <td className="px-4 py-2.5 font-medium text-fg">
                        <TranslatedText text={row.name} />
                      </td>
                      <td className="px-4 py-2.5 text-xs text-fg-muted">{row.type}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{formatCurrency(row.debit)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums">{formatCurrency(row.credit)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold tabular-nums">
                        {formatCurrency(row.balance)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-border bg-surface-subtle/75 font-semibold">
                    <td colSpan={3} className="px-4 py-3 text-right text-xs uppercase tracking-wider text-fg-muted">
                      {t('common.total')}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      {formatCurrency(tbQuery.data?.totalDebit ?? '0')}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                      {formatCurrency(tbQuery.data?.totalCredit ?? '0')}
                    </td>
                    <td className="px-4 py-3" />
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
