import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { CheckCircle2, Eye, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableToolbar, useListParams } from '@/components/data-table/data-table-toolbar';
import { PageHeader } from '@/components/layout/page-header';
import { DocStatusBadge } from '@/components/shared/doc-status-badge';
import { FormField, PermissionGate } from '@/components/shared/shared';
import { TranslatedText, TranslateInputButton } from '@/components/shared/translated-text';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input, Select } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { Badge } from '@/components/ui/primitives';
import { ApiError, apiDelete, apiList, apiPost } from '@/lib/api-client';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import type { SalesInvoiceItem } from './sales-invoices-page';

interface SalesReturnItem {
  id: string;
  number: string;
  date: string;
  status: string;
  reason: string;
  grandTotal: string;
  customer: { id: string; code: string; name: string };
  salesInvoice: { id: string; number: string };
  lines: Array<{
    id: string;
    qty: string;
    condition: 'GOOD' | 'DAMAGED';
    lineTotal: string;
    product: { sku: string; name: string };
    uom: { code: string };
    warehouse: { code: string; name: string; type: string };
  }>;
}

interface WarehouseOption {
  id: string;
  code: string;
  name: string;
  type: 'NORMAL' | 'DAMAGED';
}

interface DraftRetLine {
  salesInvoiceLineId: string;
  label: string;
  remaining: number;
  qty: string;
  condition: 'GOOD' | 'DAMAGED';
  warehouseId: string;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function SalesReturnsPage(): ReactNode {
  const { t } = useT();
  const lp = useListParams({ sortOrder: 'desc' });
  const qc = useQueryClient();
  const statusFilter = lp.get('status');

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedInvId, setSelectedInvId] = useState('');
  const [date, setDate] = useState(todayIso());
  const [reason, setReason] = useState('');
  const [draftLines, setDraftLines] = useState<DraftRetLine[]>([]);
  const [viewing, setViewing] = useState<SalesReturnItem | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    doc: SalesReturnItem;
    action: 'post' | 'cancel' | 'delete';
  } | null>(null);

  const listQuery = useQuery({
    queryKey: ['sales-returns', 'list', lp.page, lp.limit, lp.search, lp.sortOrder, statusFilter],
    queryFn: ({ signal }) =>
      apiList<SalesReturnItem>(
        '/sales-returns',
        {
          page: lp.page,
          limit: lp.limit,
          search: lp.search || undefined,
          sortOrder: lp.sortOrder,
          status: statusFilter || undefined,
        },
        signal,
      ),
  });

  const postedInvsQuery = useQuery({
    queryKey: ['sales-invoices', 'posted-for-return'],
    enabled: createOpen,
    queryFn: () => apiList<SalesInvoiceItem>('/sales-invoices', { limit: 100, status: 'POSTED' }),
  });

  const warehousesQuery = useQuery({
    queryKey: ['warehouses', 'options-return'],
    enabled: createOpen,
    queryFn: () => apiList<WarehouseOption>('/warehouses', { limit: 100, isActive: true }),
  });

  const damagedWarehouses = (warehousesQuery.data?.items ?? []).filter((w) => w.type === 'DAMAGED');

  const invalidate = (): void => {
    void qc.invalidateQueries({ queryKey: ['sales-returns'] });
    void qc.invalidateQueries({ queryKey: ['sales-invoices'] });
    void qc.invalidateQueries({ queryKey: ['inventory'] });
  };

  const handleSelectInv = (invId: string): void => {
    setSelectedInvId(invId);
    const inv = (postedInvsQuery.data?.items ?? []).find((x) => x.id === invId);
    if (!inv) {
      setDraftLines([]);
      return;
    }
    setDraftLines(
      inv.lines
        .map((l) => {
          const remaining = Math.max(0, Number(l.qty));
          return {
            salesInvoiceLineId: l.id,
            label: `${l.product.sku} — ${l.product.name} (${l.uom.code})`,
            remaining,
            qty: '0',
            condition: 'GOOD' as const,
            warehouseId: '',
          };
        })
        .filter((l) => l.remaining > 0),
    );
  };

  const createMutation = useMutation({
    mutationFn: () =>
      apiPost<SalesReturnItem>('/sales-returns', {
        salesInvoiceId: selectedInvId,
        date,
        reason: reason.trim(),
        lines: draftLines
          .filter((l) => Number(l.qty) > 0)
          .map((l) => ({
            salesInvoiceLineId: l.salesInvoiceLineId,
            qty: l.qty,
            condition: l.condition,
            warehouseId: l.condition === 'DAMAGED' && l.warehouseId ? l.warehouseId : undefined,
          })),
      }),
    onSuccess: () => {
      toast.success('Retur penjualan berhasil dibuat');
      setCreateOpen(false);
      setSelectedInvId('');
      setReason('');
      setDraftLines([]);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal membuat retur penjualan'),
  });

  const actionMutation = useMutation({
    mutationFn: async ({ doc, action }: { doc: SalesReturnItem; action: 'post' | 'cancel' | 'delete' }) => {
      if (action === 'delete') return apiDelete(`/sales-returns/${doc.id}`);
      return apiPost(`/sales-returns/${doc.id}/${action}`);
    },
    onSuccess: (_d, vars) => {
      const label = { post: 'diposting (stok retur & nota kredit)', cancel: 'dibatalkan', delete: 'dihapus' }[vars.action];
      toast.success(`Retur ${vars.doc.number} berhasil ${label}`);
      setConfirmAction(null);
      setViewing(null);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal memproses retur'),
  });

  const columns: ColumnDef<SalesReturnItem>[] = [
    {
      accessorKey: 'number',
      header: 'Nomor Retur',
      cell: ({ row }) => <span className="font-mono text-xs font-semibold">{row.original.number}</span>,
    },
    {
      accessorKey: 'date',
      header: 'Tanggal',
      cell: ({ row }) => formatDate(row.original.date),
    },
    {
      accessorKey: 'salesInvoice.number',
      header: 'Ref. Invoice',
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.salesInvoice.number}</span>,
    },
    {
      accessorKey: 'customer.name',
      header: 'Customer',
    },
    {
      accessorKey: 'grandTotal',
      header: 'Nilai Retur',
      meta: { align: 'right' },
      cell: ({ row }) => <span className="font-mono font-medium">{formatCurrency(row.original.grandTotal)}</span>,
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => <DocStatusBadge status={row.original.status} />,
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
            {doc.status === 'DRAFT' && (
              <PermissionGate permission="sales.return">
                <Button size="icon" variant="ghost" title="Posting" onClick={() => setConfirmAction({ doc, action: 'post' })}>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                </Button>
                <Button size="icon" variant="ghost" title="Hapus" onClick={() => setConfirmAction({ doc, action: 'delete' })}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </PermissionGate>
            )}
            {(doc.status === 'DRAFT' || doc.status === 'POSTED') && (
              <PermissionGate permission="sales.return">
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
        title={t('sales.ret.title')}
        description={t('sales.ret.desc')}
        actions={
          <PermissionGate permission="sales.return">
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              {t('sales.ret.add')}
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder="Cari nomor retur..."
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label="Filter status" className="w-44" value={statusFilter} onChange={(e) => lp.setParam('status', e.target.value)}>
          <option value="">Semua Status</option>
          <option value="DRAFT">Draft</option>
          <option value="POSTED">Diposting</option>
          <option value="CANCELLED">Dibatalkan</option>
        </Select>
      </DataTableToolbar>

      <DataTable
        label="Tabel Retur Penjualan"
        columns={columns}
        data={listQuery.data?.items ?? []}
        meta={listQuery.data?.meta}
        isLoading={listQuery.isLoading}
        onPageChange={lp.setPage}
        hasActiveFilter={lp.hasActiveFilter}
        onResetFilter={lp.resetAll}
        emptyTitle="Belum ada retur penjualan"
        emptyDescription="Retur penjualan dibuat dari invoice yang sudah diposting."
      />

      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title="Buat Retur Penjualan" size="xl">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField id="ret-inv" label="Pilih Invoice (Posted)" required>
              <Select id="ret-inv" value={selectedInvId} onChange={(e) => handleSelectInv(e.target.value)}>
                <option value="">— Pilih Invoice —</option>
                {(postedInvsQuery.data?.items ?? []).map((inv) => (
                  <option key={inv.id} value={inv.id}>
                    {inv.number} — {inv.customer.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="ret-date" label="Tanggal Retur" required>
              <Input id="ret-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </FormField>
            <FormField id="ret-reason" label={t('common.reason')} required>
              <div className="flex items-center gap-2">
                <Input id="ret-reason" placeholder="Barang rusak / salah kirim" value={reason} onChange={(e) => setReason(e.target.value)} />
                <TranslateInputButton value={reason} onTranslated={setReason} />
              </div>
            </FormField>
          </div>

          {draftLines.length > 0 && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-fg-muted">
                  <th className="py-1.5">Produk</th>
                  <th className="py-1.5 text-right">Maks Qty</th>
                  <th className="py-1.5 text-right w-24">Qty Retur</th>
                  <th className="py-1.5 w-32">Kondisi</th>
                  <th className="py-1.5 w-44">Gudang (Jika Rusak)</th>
                </tr>
              </thead>
              <tbody>
                {draftLines.map((line, i) => (
                  <tr key={line.salesInvoiceLineId} className="border-b border-border/60">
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
                    <td className="py-2 pl-2">
                      <Select
                        value={line.condition}
                        onChange={(e) =>
                          setDraftLines((prev) =>
                            prev.map((x, idx) =>
                              idx === i ? { ...x, condition: e.target.value as 'GOOD' | 'DAMAGED', warehouseId: '' } : x,
                            ),
                          )
                        }
                      >
                        <option value="GOOD">GOOD (Baik)</option>
                        <option value="DAMAGED">DAMAGED (Rusak)</option>
                      </Select>
                    </td>
                    <td className="py-2 pl-2">
                      {line.condition === 'DAMAGED' ? (
                        <Select
                          value={line.warehouseId}
                          onChange={(e) =>
                            setDraftLines((prev) => prev.map((x, idx) => (idx === i ? { ...x, warehouseId: e.target.value } : x)))
                          }
                        >
                          <option value="">Default Gudang Rusak</option>
                          {damagedWarehouses.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.code} — {w.name}
                            </option>
                          ))}
                        </Select>
                      ) : (
                        <span className="text-fg-muted">Otomatis gudang asal</span>
                      )}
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
              disabled={!selectedInvId || !reason.trim() || draftLines.every((l) => Number(l.qty) <= 0)}
              loading={createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              Simpan Draft Retur
            </Button>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog open={Boolean(viewing)} onClose={() => setViewing(null)} title={viewing ? `Detail ${viewing.number}` : ''} size="lg">
        {viewing && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-md bg-surface-subtle p-3">
              <div>
                <p className="text-xs text-fg-muted">Customer & Invoice</p>
                <p className="font-medium">{viewing.customer.name}</p>
                <p className="font-mono text-xs text-fg-muted">{viewing.salesInvoice.number}</p>
              </div>
              <div>
                <p className="text-xs text-fg-muted">{t('common.reason')} & {t('common.status')}</p>
                <p><TranslatedText text={viewing.reason} /></p>
                <DocStatusBadge status={viewing.status} />
              </div>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-fg-muted">
                  <th className="py-2">Produk</th>
                  <th className="py-2">Kondisi</th>
                  <th className="py-2">Gudang</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Nilai</th>
                </tr>
              </thead>
              <tbody>
                {viewing.lines.map((l) => (
                  <tr key={l.id} className="border-b border-border/60">
                    <td className="py-2">
                      <span className="font-mono">{l.product.sku}</span> — {l.product.name} ({l.uom.code})
                    </td>
                    <td className="py-2">
                      <Badge variant={l.condition === 'GOOD' ? 'success' : 'warning'}>{l.condition}</Badge>
                    </td>
                    <td className="py-2">{l.warehouse.code}</td>
                    <td className="py-2 text-right font-mono">{formatNumber(l.qty)}</td>
                    <td className="py-2 text-right font-mono">{formatCurrency(l.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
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
        description="Posting retur akan mengembalikan stok sesuai kondisi dan mengurangi piutang invoice."
      />
    </div>
  );
}
