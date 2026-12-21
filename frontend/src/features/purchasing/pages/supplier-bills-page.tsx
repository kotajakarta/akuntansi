import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { CheckCircle2, Download, Eye, Plus, Trash2, X } from 'lucide-react';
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
import { ApiError, apiDelete, apiDownloadCsv, apiList, apiPost } from '@/lib/api-client';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import type { GoodsReceiptItem } from './goods-receipts-page';

export interface SupplierBillItem {
  id: string;
  number: string;
  supplierInvoiceNo: string;
  taxInvoiceNo: string | null;
  date: string;
  dueDate: string;
  status: string;
  paymentStatus: string;
  subtotal: string;
  discountTotal: string;
  taxTotal: string;
  grandTotal: string;
  paidAmount: string;
  outstanding: string;
  supplier: { id: string; code: string; name: string };
  lines: Array<{
    id: string;
    qty: string;
    unitPrice: string;
    lineTotal: string;
    product: { sku: string; name: string };
    uom: { code: string };
  }>;
}

interface BillDraftLine {
  goodsReceiptLineId: string;
  label: string;
  remaining: number;
  qty: string;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function SupplierBillsPage(): ReactNode {
  const { t, bi } = useT();
  const lp = useListParams({ sortOrder: 'desc' });
  const qc = useQueryClient();
  const statusFilter = lp.get('status');
  const paymentFilter = lp.get('paymentStatus');

  const [exporting, setExporting] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedGrnId, setSelectedGrnId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [date, setDate] = useState(todayIso());
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');
  const [taxInvoiceNo, setTaxInvoiceNo] = useState('');
  const [draftLines, setDraftLines] = useState<BillDraftLine[]>([]);
  const [viewing, setViewing] = useState<SupplierBillItem | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    doc: SupplierBillItem;
    action: 'post' | 'cancel' | 'delete';
  } | null>(null);

  const listQuery = useQuery({
    queryKey: ['supplier-bills', 'list', lp.page, lp.limit, lp.search, lp.sortOrder, statusFilter, paymentFilter],
    queryFn: ({ signal }) =>
      apiList<SupplierBillItem>(
        '/supplier-bills',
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

  const postedGrnsQuery = useQuery({
    queryKey: ['goods-receipts', 'posted-for-bill'],
    enabled: createOpen,
    queryFn: () => apiList<GoodsReceiptItem>('/goods-receipts', { limit: 100, status: 'POSTED' }),
  });

  const invalidate = (): void => {
    void qc.invalidateQueries({ queryKey: ['supplier-bills'] });
    void qc.invalidateQueries({ queryKey: ['goods-receipts'] });
  };

  const handleSelectGrn = (grnId: string): void => {
    setSelectedGrnId(grnId);
    const grn = (postedGrnsQuery.data?.items ?? []).find((g) => g.id === grnId);
    if (!grn) {
      setSupplierId('');
      setDraftLines([]);
      return;
    }
    setSupplierId(grn.purchaseOrder.supplierId);
    setDraftLines(
      grn.lines
        .map((l) => {
          const remaining = Math.max(
            0,
            (Number(l.baseQty) - Number(l.billedBaseQty)) / (Number(l.conversionFactor) || 1),
          );
          return {
            goodsReceiptLineId: l.id,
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
      apiPost<SupplierBillItem>('/supplier-bills', {
        supplierId,
        date,
        supplierInvoiceNo: supplierInvoiceNo.trim(),
        taxInvoiceNo: taxInvoiceNo.trim() || undefined,
        lines: draftLines
          .filter((l) => Number(l.qty) > 0)
          .map((l) => ({ goodsReceiptLineId: l.goodsReceiptLineId, qty: l.qty })),
      }),
    onSuccess: () => {
      toast.success(bi('Tagihan supplier berhasil dibuat', 'Supplier bill created'));
      setCreateOpen(false);
      setSelectedGrnId('');
      setSupplierId('');
      setSupplierInvoiceNo('');
      setTaxInvoiceNo('');
      setDraftLines([]);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal membuat tagihan supplier', 'Failed to create supplier bill')),
  });

  const actionMutation = useMutation({
    mutationFn: async ({ doc, action }: { doc: SupplierBillItem; action: 'post' | 'cancel' | 'delete' }) => {
      if (action === 'delete') return apiDelete(`/supplier-bills/${doc.id}`);
      return apiPost(`/supplier-bills/${doc.id}/${action}`);
    },
    onSuccess: (_d, vars) => {
      const label = {
        post: bi('diposting ke hutang usaha', 'posted to accounts payable'),
        cancel: bi('dibatalkan', 'cancelled'),
        delete: bi('dihapus', 'deleted'),
      }[vars.action];
      toast.success(bi(`Tagihan ${vars.doc.number} berhasil ${label}`, `Bill ${vars.doc.number} ${label}`));
      setConfirmAction(null);
      setViewing(null);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal memproses tagihan', 'Failed to process bill')),
  });

  const handleExport = async (): Promise<void> => {
    setExporting(true);
    try {
      await apiDownloadCsv('/reporting/exports/purchases.csv', 'laporan-pembelian.csv');
      toast.success(bi('CSV pembelian berhasil diunduh', 'Purchases CSV downloaded'));
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : bi('Gagal mengunduh CSV', 'Failed to download CSV'));
    } finally {
      setExporting(false);
    }
  };

  const columns: ColumnDef<SupplierBillItem>[] = [
    {
      accessorKey: 'number',
      header: bi('Nomor Bill', 'Bill Number'),
      cell: ({ row }) => (
        <div>
          <p className="font-mono text-xs font-semibold">{row.original.number}</p>
          <p className="text-xs text-fg-muted">Inv: {row.original.supplierInvoiceNo}</p>
        </div>
      ),
    },
    {
      accessorKey: 'date',
      header: bi('Tanggal / Jatuh Tempo', 'Date / Due Date'),
      cell: ({ row }) => (
        <div className="text-xs">
          <p>{formatDate(row.original.date)}</p>
          <p className="text-fg-muted">{bi('JT', 'Due')}: {formatDate(row.original.dueDate)}</p>
        </div>
      ),
    },
    {
      accessorKey: 'supplier.name',
      header: t('common.supplier'),
    },
    {
      accessorKey: 'grandTotal',
      header: t('common.total'),
      meta: { align: 'right' },
      cell: ({ row }) => <span className="font-mono font-medium">{formatCurrency(row.original.grandTotal)}</span>,
    },
    {
      accessorKey: 'outstanding',
      header: bi('Sisa Hutang', 'Outstanding'),
      meta: { align: 'right' },
      cell: ({ row }) => <span className="font-mono">{formatCurrency(row.original.outstanding)}</span>,
    },
    {
      id: 'status',
      header: t('common.status'),
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-1">
          <DocStatusBadge status={row.original.status} />
          <PaymentStatusBadge status={row.original.paymentStatus} />
        </div>
      ),
    },
    {
      id: 'actions',
      header: t('common.actions'),
      meta: { align: 'right' },
      cell: ({ row }) => {
        const doc = row.original;
        return (
          <div className="flex items-center justify-end gap-1">
            <Button size="icon" variant="ghost" title={t('common.detail')} onClick={() => setViewing(doc)}>
              <Eye className="h-4 w-4" />
            </Button>
            {doc.status === 'DRAFT' && (
              <PermissionGate permission="purchasing.bill">
                <Button size="icon" variant="ghost" title={t('common.post')} onClick={() => setConfirmAction({ doc, action: 'post' })}>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                </Button>
                <Button size="icon" variant="ghost" title={t('common.delete')} onClick={() => setConfirmAction({ doc, action: 'delete' })}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </PermissionGate>
            )}
            {(doc.status === 'DRAFT' || doc.status === 'POSTED') && (
              <PermissionGate permission="purchasing.bill">
                <Button size="icon" variant="ghost" title={t('common.cancel')} onClick={() => setConfirmAction({ doc, action: 'cancel' })}>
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
        title={t('purch.bills.title')}
        description={t('purch.bills.desc')}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={handleExport} loading={exporting}>
              <Download className="h-4 w-4" />
              {t('common.exportCsv')}
            </Button>
            <PermissionGate permission="purchasing.bill">
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="h-4 w-4" />
                {t('purch.bills.add')}
              </Button>
            </PermissionGate>
          </div>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder={bi('Cari nomor tagihan atau invoice supplier...', 'Search bill number or supplier invoice...')}
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label={bi('Filter status', 'Filter status')} className="w-40" value={statusFilter} onChange={(e) => lp.setParam('status', e.target.value)}>
          <option value="">{bi('Semua Status', 'All Statuses')}</option>
          <option value="DRAFT">{t('status.DRAFT')}</option>
          <option value="POSTED">{t('status.POSTED')}</option>
          <option value="CANCELLED">{t('status.CANCELLED')}</option>
        </Select>
        <Select aria-label={bi('Filter pembayaran', 'Filter payment status')} className="w-44" value={paymentFilter} onChange={(e) => lp.setParam('paymentStatus', e.target.value)}>
          <option value="">{bi('Semua Pembayaran', 'All Payments')}</option>
          <option value="UNPAID">{bi('Belum Dibayar', 'Unpaid')}</option>
          <option value="PARTIAL">{bi('Dibayar Sebagian', 'Partially Paid')}</option>
          <option value="PAID">{bi('Lunas', 'Paid')}</option>
        </Select>
      </DataTableToolbar>

      <DataTable
        label={bi('Tabel Tagihan Supplier', 'Supplier bills table')}
        columns={columns}
        data={listQuery.data?.items ?? []}
        meta={listQuery.data?.meta}
        isLoading={listQuery.isLoading}
        onPageChange={lp.setPage}
        hasActiveFilter={lp.hasActiveFilter}
        onResetFilter={lp.resetAll}
        emptyTitle={bi('Belum ada tagihan supplier', 'No supplier bills yet')}
        emptyDescription={bi('Buat tagihan supplier berdasarkan GRN yang telah diposting.', 'Create a supplier bill from a posted GRN.')}
      />

      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title={t('purch.bills.add')} size="lg">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="bill-grn" label={bi('Pilih GRN (Posted)', 'Select GRN (Posted)')} required>
              <Select id="bill-grn" value={selectedGrnId} onChange={(e) => handleSelectGrn(e.target.value)}>
                <option value="">{bi('— Pilih GRN —', '— Select GRN —')}</option>
                {(postedGrnsQuery.data?.items ?? []).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.number} (PO: {g.purchaseOrder.number})
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="bill-date" label={bi('Tanggal Tagihan', 'Bill Date')} required>
              <Input id="bill-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </FormField>
            <FormField id="bill-inv" label={bi('No. Invoice Supplier', 'Supplier Invoice No.')} required>
              <Input id="bill-inv" placeholder="INV-SUP-001" value={supplierInvoiceNo} onChange={(e) => setSupplierInvoiceNo(e.target.value)} />
            </FormField>
            <FormField id="bill-fp" label={bi('No. Faktur Pajak (Opsional)', 'Tax Invoice No. (Optional)')}>
              <Input id="bill-fp" placeholder="010.000-26.00000001" value={taxInvoiceNo} onChange={(e) => setTaxInvoiceNo(e.target.value)} />
            </FormField>
          </div>

          {draftLines.length > 0 && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-fg-muted">
                  <th className="py-1.5">{t('common.product')}</th>
                  <th className="py-1.5 text-right">{bi('Sisa Belum Ditagih', 'Unbilled Remaining')}</th>
                  <th className="py-1.5 text-right w-32">{bi('Qty Tagih', 'Bill Qty')}</th>
                </tr>
              </thead>
              <tbody>
                {draftLines.map((line, i) => (
                  <tr key={line.goodsReceiptLineId} className="border-b border-border/60">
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
              {t('common.cancel')}
            </Button>
            <Button
              disabled={!supplierId || !supplierInvoiceNo.trim() || draftLines.every((l) => Number(l.qty) <= 0)}
              loading={createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              {bi('Simpan Draft Tagihan', 'Save Bill Draft')}
            </Button>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog open={Boolean(viewing)} onClose={() => setViewing(null)} title={viewing ? `${t('common.detail')} ${viewing.number}` : ''} size="lg">
        {viewing && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-md bg-surface-subtle p-3">
              <div>
                <p className="text-xs text-fg-muted">{t('common.supplier')}</p>
                <p className="font-medium">{viewing.supplier.name}</p>
                <p className="text-xs text-fg-muted">{bi('No. Inv', 'Inv No.')}: {viewing.supplierInvoiceNo}</p>
              </div>
              <div>
                <p className="text-xs text-fg-muted">{bi('Status & Pembayaran', 'Status & Payment')}</p>
                <div className="flex gap-1.5 mt-1">
                  <DocStatusBadge status={viewing.status} />
                  <PaymentStatusBadge status={viewing.paymentStatus} />
                </div>
              </div>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-fg-muted">
                  <th className="py-2">{t('common.product')}</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">{bi('Harga', 'Price')}</th>
                  <th className="py-2 text-right">{t('common.total')}</th>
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
            <div className="flex justify-end gap-6 font-mono text-sm">
              <span>{t('common.total')}: {formatCurrency(viewing.grandTotal)}</span>
              <span className="font-semibold">{bi('Sisa', 'Outstanding')}: {formatCurrency(viewing.outstanding)}</span>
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
        confirmLabel={confirmAction ? { post: t('common.post'), cancel: t('common.cancel'), delete: t('common.delete') }[confirmAction.action] : t('common.yes')}
        title={
          confirmAction
            ? `${{ post: t('common.post'), cancel: t('common.cancel'), delete: t('common.delete') }[confirmAction.action]} ${confirmAction.doc.number}?`
            : ''
        }
        description={bi('Posting tagihan supplier akan menjurnal GRNI, PPN Masukan, dan Hutang Usaha.', 'Posting supplier bill will journal GRNI, Input VAT, and Accounts Payable.')}
      />
    </div>
  );
}
