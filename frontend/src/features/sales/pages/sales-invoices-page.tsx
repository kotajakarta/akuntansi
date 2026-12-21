import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { CheckCircle2, Download, Eye, FileText, Plus, Printer, Trash2, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableToolbar, useListParams } from '@/components/data-table/data-table-toolbar';
import { PageHeader } from '@/components/layout/page-header';
import { DocStatusBadge, PaymentStatusBadge } from '@/components/shared/doc-status-badge';
import { FormField, PermissionGate } from '@/components/shared/shared';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input, Select } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { ApiError, apiDelete, apiDownloadCsv, apiList, apiPatch, apiPost } from '@/lib/api-client';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import type { DeliveryOrderItem } from './delivery-orders-page';

export interface SalesInvoiceLineView {
  id: string;
  qty: string;
  unitPrice: string;
  discountAmount: string;
  dppAmount: string;
  taxAmount: string;
  lineTotal: string;
  product: { id: string; sku: string; name: string };
  uom: { id: string; code: string; name: string };
}

export interface SalesInvoiceItem {
  id: string;
  number: string;
  date: string;
  dueDate: string;
  status: string;
  paymentStatus: string;
  taxInvoiceNo: string | null;
  taxInvoiceDate: string | null;
  subtotal: string;
  discountTotal: string;
  headerDiscountAmount: string;
  dppTotal: string;
  taxTotal: string;
  grandTotal: string;
  paidAmount: string;
  creditedAmount: string;
  outstanding: string;
  notes: string | null;
  customer: { id: string; code: string; name: string };
  salesOrder: { id: string; number: string };
  lines: SalesInvoiceLineView[];
}

interface InvDraftLine {
  deliveryOrderLineId: string;
  label: string;
  remaining: number;
  qty: string;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function SalesInvoicesPage(): ReactNode {
  const { t } = useT();
  const lp = useListParams({ sortOrder: 'desc' });
  const qc = useQueryClient();
  const statusFilter = lp.get('status');
  const paymentFilter = lp.get('paymentStatus');

  const [exporting, setExporting] = useState<'sales' | 'coretax' | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedDoId, setSelectedDoId] = useState('');
  const [salesOrderId, setSalesOrderId] = useState('');
  const [date, setDate] = useState(todayIso());
  const [headerDiscountAmount, setHeaderDiscountAmount] = useState('0');
  const [draftLines, setDraftLines] = useState<InvDraftLine[]>([]);
  const [viewing, setViewing] = useState<SalesInvoiceItem | null>(null);
  const [taxModal, setTaxModal] = useState<SalesInvoiceItem | null>(null);
  const [taxInvoiceNo, setTaxInvoiceNo] = useState('');
  const [taxInvoiceDate, setTaxInvoiceDate] = useState(todayIso());
  const [confirmAction, setConfirmAction] = useState<{
    doc: SalesInvoiceItem;
    action: 'post' | 'cancel' | 'delete';
  } | null>(null);

  const listQuery = useQuery({
    queryKey: ['sales-invoices', 'list', lp.page, lp.limit, lp.search, lp.sortOrder, statusFilter, paymentFilter],
    queryFn: ({ signal }) =>
      apiList<SalesInvoiceItem>(
        '/sales-invoices',
        {
          page: lp.page,
          limit: lp.limit,
          search: lp.search || undefined,
          sortOrder: lp.sortOrder,
          status: statusFilter || undefined,
          paymentStatus: paymentFilter || undefined,
        },
        signal,
      ),
  });

  const postedDosQuery = useQuery({
    queryKey: ['delivery-orders', 'posted-for-invoice'],
    enabled: createOpen,
    queryFn: () => apiList<DeliveryOrderItem>('/delivery-orders', { limit: 100, status: 'POSTED' }),
  });

  const invalidate = (): void => {
    void qc.invalidateQueries({ queryKey: ['sales-invoices'] });
    void qc.invalidateQueries({ queryKey: ['delivery-orders'] });
  };

  const handleSelectDo = (doId: string): void => {
    setSelectedDoId(doId);
    const dOrder = (postedDosQuery.data?.items ?? []).find((d) => d.id === doId);
    if (!dOrder) {
      setSalesOrderId('');
      setDraftLines([]);
      return;
    }
    setSalesOrderId(dOrder.salesOrder.id);
    setDraftLines(
      dOrder.lines
        .map((l) => {
          const remaining = Math.max(
            0,
            (Number(l.baseQty) - Number(l.invoicedBaseQty)) / (Number(l.conversionFactor) || 1),
          );
          return {
            deliveryOrderLineId: l.id,
            label: `${l.product.sku} — ${l.product.name} (${l.uom.code})`,
            remaining,
            qty: remaining > 0 ? String(remaining) : '0',
          };
        })
        .filter((l) => l.remaining > 0),
    );
  };

  const createMutation = useMutation({
    mutationFn: () =>
      apiPost<SalesInvoiceItem>('/sales-invoices', {
        salesOrderId,
        date,
        headerDiscountAmount: headerDiscountAmount.trim() || '0',
        lines: draftLines
          .filter((l) => Number(l.qty) > 0)
          .map((l) => ({ deliveryOrderLineId: l.deliveryOrderLineId, qty: l.qty })),
      }),
    onSuccess: () => {
      toast.success('Invoice penjualan berhasil dibuat');
      setCreateOpen(false);
      setSelectedDoId('');
      setSalesOrderId('');
      setHeaderDiscountAmount('0');
      setDraftLines([]);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal membuat invoice'),
  });

  const actionMutation = useMutation({
    mutationFn: async ({ doc, action }: { doc: SalesInvoiceItem; action: 'post' | 'cancel' | 'delete' }) => {
      if (action === 'delete') return apiDelete(`/sales-invoices/${doc.id}`);
      return apiPost(`/sales-invoices/${doc.id}/${action}`);
    },
    onSuccess: (_d, vars) => {
      const label = { post: 'diposting (piutang & pendapatan dijurnal)', cancel: 'dibatalkan', delete: 'dihapus' }[vars.action];
      toast.success(`Invoice ${vars.doc.number} berhasil ${label}`);
      setConfirmAction(null);
      setViewing(null);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal memproses invoice'),
  });

  const taxMutation = useMutation({
    mutationFn: () =>
      apiPatch(`/sales-invoices/${taxModal?.id}/tax-invoice`, {
        taxInvoiceNo: taxInvoiceNo.trim(),
        taxInvoiceDate,
      }),
    onSuccess: () => {
      toast.success('Nomor Faktur Pajak berhasil disimpan');
      setTaxModal(null);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal menyimpan Faktur Pajak'),
  });

  const handleExport = async (kind: 'sales' | 'coretax'): Promise<void> => {
    setExporting(kind);
    try {
      const path = kind === 'sales' ? '/reporting/exports/sales.csv' : '/reporting/exports/coretax.csv';
      const filename = kind === 'sales' ? 'laporan-penjualan.csv' : 'coretax-keluaran.csv';
      await apiDownloadCsv(path, filename);
      toast.success(`${filename} berhasil diunduh`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Gagal mengunduh CSV');
    } finally {
      setExporting(null);
    }
  };

  const columns: ColumnDef<SalesInvoiceItem>[] = [
    {
      accessorKey: 'number',
      header: 'Nomor Invoice',
      cell: ({ row }) => (
        <div>
          <p className="font-mono text-xs font-semibold">{row.original.number}</p>
          {row.original.taxInvoiceNo && <p className="font-mono text-[11px] text-fg-muted">FP: {row.original.taxInvoiceNo}</p>}
        </div>
      ),
    },
    {
      accessorKey: 'date',
      header: 'Tanggal / JT',
      cell: ({ row }) => (
        <div className="text-xs">
          <p>{formatDate(row.original.date)}</p>
          <p className="text-fg-muted">JT: {formatDate(row.original.dueDate)}</p>
        </div>
      ),
    },
    {
      accessorKey: 'customer.name',
      header: 'Customer',
    },
    {
      accessorKey: 'grandTotal',
      header: 'Grand Total',
      meta: { align: 'right' },
      cell: ({ row }) => <span className="font-mono font-medium">{formatCurrency(row.original.grandTotal)}</span>,
    },
    {
      accessorKey: 'outstanding',
      header: 'Sisa Piutang',
      meta: { align: 'right' },
      cell: ({ row }) => <span className="font-mono">{formatCurrency(row.original.outstanding)}</span>,
    },
    {
      id: 'status',
      header: 'Status',
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-1">
          <DocStatusBadge status={row.original.status} />
          <PaymentStatusBadge status={row.original.paymentStatus} />
        </div>
      ),
    },
    {
      id: 'actions',
      header: 'Aksi',
      meta: { align: 'right' },
      cell: ({ row }) => {
        const doc = row.original;
        return (
          <div className="flex items-center justify-end gap-1">
            <Button size="icon" variant="ghost" title="Detail" onClick={() => setViewing(doc)}>
              <Eye className="h-4 w-4" />
            </Button>
            <Link
              to={`/sales/invoices/${doc.id}/print`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-fg-muted hover:bg-surface-hover hover:text-fg"
              title="Cetak Invoice PDF"
            >
              <Printer className="h-4 w-4" />
            </Link>
            {doc.status === 'POSTED' && (
              <PermissionGate permission="sales.invoice">
                <Button
                  size="icon"
                  variant="ghost"
                  title="Input Nomor Faktur Pajak"
                  onClick={() => {
                    setTaxModal(doc);
                    setTaxInvoiceNo(doc.taxInvoiceNo ?? '');
                    setTaxInvoiceDate(doc.taxInvoiceDate ? doc.taxInvoiceDate.slice(0, 10) : todayIso());
                  }}
                >
                  <FileText className="h-4 w-4 text-primary" />
                </Button>
              </PermissionGate>
            )}
            {doc.status === 'DRAFT' && (
              <PermissionGate permission="sales.invoice">
                <Button size="icon" variant="ghost" title="Posting" onClick={() => setConfirmAction({ doc, action: 'post' })}>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                </Button>
                <Button size="icon" variant="ghost" title="Hapus" onClick={() => setConfirmAction({ doc, action: 'delete' })}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </PermissionGate>
            )}
            {(doc.status === 'DRAFT' || doc.status === 'POSTED') && (
              <PermissionGate permission="sales.invoice">
                <Button size="icon" variant="ghost" title="Batalkan" onClick={() => setConfirmAction({ doc, action: 'cancel' })}>
                  <X className="h-4 w-4 text-fg-muted" />
                </Button>
              </PermissionGate>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('sales.inv.title')}
        description={t('sales.inv.desc')}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => handleExport('sales')} loading={exporting === 'sales'}>
              <Download className="h-4 w-4" />
              {t('common.exportCsv')}
            </Button>
            <PermissionGate permission="finance.read">
              <Button variant="outline" onClick={() => handleExport('coretax')} loading={exporting === 'coretax'}>
                <Download className="h-4 w-4" />
                Coretax CSV
              </Button>
            </PermissionGate>
            <PermissionGate permission="sales.invoice">
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" />
                {t('sales.inv.add')}
              </Button>
            </PermissionGate>
          </div>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder="Cari nomor invoice atau customer..."
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label="Filter status" className="w-40" value={statusFilter} onChange={(e) => lp.setParam('status', e.target.value)}>
          <option value="">Semua Status</option>
          <option value="DRAFT">Draft</option>
          <option value="POSTED">Diposting</option>
          <option value="CANCELLED">Dibatalkan</option>
        </Select>
        <Select aria-label="Filter pembayaran" className="w-44" value={paymentFilter} onChange={(e) => lp.setParam('paymentStatus', e.target.value)}>
          <option value="">Semua Pembayaran</option>
          <option value="UNPAID">Belum Dibayar</option>
          <option value="PARTIAL">Dibayar Sebagian</option>
          <option value="PAID">Lunas</option>
        </Select>
      </DataTableToolbar>

      <DataTable
        label="Tabel Invoice Penjualan"
        columns={columns}
        data={listQuery.data?.items ?? []}
        meta={listQuery.data?.meta}
        isLoading={listQuery.isLoading}
        onPageChange={lp.setPage}
        hasActiveFilter={lp.hasActiveFilter}
        onResetFilter={lp.resetAll}
        emptyTitle="Belum ada invoice penjualan"
        emptyDescription="Buat invoice dari Surat Jalan yang telah diposting."
      />

      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title="Buat Invoice Penjualan" size="lg">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField id="inv-do" label="Pilih Surat Jalan (Posted)" required>
              <Select id="inv-do" value={selectedDoId} onChange={(e) => handleSelectDo(e.target.value)}>
                <option value="">— Pilih Surat Jalan —</option>
                {(postedDosQuery.data?.items ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.number} (SO: {d.salesOrder.number})
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="inv-date" label="Tanggal Invoice" required>
              <Input id="inv-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </FormField>
            <FormField id="inv-hdisc" label="Diskon Header (Rp)">
              <Input id="inv-hdisc" value={headerDiscountAmount} onChange={(e) => setHeaderDiscountAmount(e.target.value)} />
            </FormField>
          </div>

          {draftLines.length > 0 && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-fg-muted">
                  <th className="py-1.5">Produk</th>
                  <th className="py-1.5 text-right">Sisa DO</th>
                  <th className="py-1.5 text-right w-32">Qty Faktur</th>
                </tr>
              </thead>
              <tbody>
                {draftLines.map((line, i) => (
                  <tr key={line.deliveryOrderLineId} className="border-b border-border/60">
                    <td className="py-2">{line.label}</td>
                    <td className="py-2 text-right font-mono">{formatNumber(line.remaining)}</td>
                    <td className="py-2 text-right">
                      <Input
                        value={line.qty}
                        onChange={(e) =>
                          setDraftLines((prev) => prev.map((x, idx) => (idx === i ? { ...x, qty: e.target.value } : x)))
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Batal
            </Button>
            <Button
              disabled={!salesOrderId || draftLines.every((l) => Number(l.qty) <= 0)}
              loading={createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              Simpan Draft Invoice
            </Button>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog open={Boolean(taxModal)} onClose={() => setTaxModal(null)} title={`Faktur Pajak ${taxModal?.number ?? ''}`} size="sm">
        <div className="space-y-4">
          <FormField id="fp-no" label="Nomor Seri Faktur Pajak (13–20 digit angka)" required>
            <Input id="fp-no" placeholder="0100002600000001" value={taxInvoiceNo} onChange={(e) => setTaxInvoiceNo(e.target.value)} />
          </FormField>
          <FormField id="fp-date" label="Tanggal Faktur Pajak" required>
            <Input id="fp-date" type="date" value={taxInvoiceDate} onChange={(e) => setTaxInvoiceDate(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setTaxModal(null)}>
              Batal
            </Button>
            <Button disabled={!taxInvoiceNo.trim()} loading={taxMutation.isPending} onClick={() => taxMutation.mutate()}>
              Simpan Faktur Pajak
            </Button>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog open={Boolean(viewing)} onClose={() => setViewing(null)} title={viewing ? `Detail ${viewing.number}` : ''} size="lg">
        {viewing && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-md bg-surface-subtle p-3">
              <div>
                <p className="text-xs text-fg-muted">Customer</p>
                <p className="font-medium">{viewing.customer.name}</p>
                <p className="text-xs text-fg-muted">SO: {viewing.salesOrder.number}</p>
              </div>
              <div>
                <p className="text-xs text-fg-muted">Status</p>
                <div className="mt-1 flex gap-1.5">
                  <DocStatusBadge status={viewing.status} />
                  <PaymentStatusBadge status={viewing.paymentStatus} />
                </div>
              </div>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-fg-muted">
                  <th className="py-2">Produk</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Harga</th>
                  <th className="py-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {viewing.lines.map((l) => (
                  <tr key={l.id} className="border-b border-border/60">
                    <td className="py-2">
                      <span className="font-mono">{l.product.sku}</span> — {l.product.name} ({l.uom.code})
                    </td>
                    <td className="py-2 text-right font-mono">{formatNumber(l.qty)}</td>
                    <td className="py-2 text-right font-mono">{formatCurrency(l.unitPrice)}</td>
                    <td className="py-2 text-right font-mono font-medium">{formatCurrency(l.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex items-center justify-between pt-2">
              <Link to={`/sales/invoices/${viewing.id}/print`} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
                <Printer className="h-4 w-4" />
                Cetak Invoice A4
              </Link>
              <span className="font-mono text-base font-semibold">Total: {formatCurrency(viewing.grandTotal)}</span>
            </div>
          </div>
        )}
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => confirmAction && actionMutation.mutate(confirmAction)}
        loading={actionMutation.isPending}
        destructive={confirmAction?.action !== 'post'}
        confirmLabel={confirmAction ? { post: 'Posting', cancel: 'Batalkan', delete: 'Hapus' }[confirmAction.action] : 'Ya'}
        title={
          confirmAction
            ? `${{ post: 'Posting', cancel: 'Batalkan', delete: 'Hapus' }[confirmAction.action]} ${confirmAction.doc.number}?`
            : ''
        }
        description="Posting invoice akan membukukan Piutang Usaha, Pendapatan Penjualan, dan PPN Keluaran."
      />
    </div>
  );
}
