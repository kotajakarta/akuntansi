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
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { ApiError, apiDelete, apiList, apiPost } from '@/lib/api-client';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import type { PurchaseOrderItem } from './purchase-orders-page';

export interface GoodsReceiptLineView {
  id: string;
  purchaseOrderLineId: string;
  productId: string;
  uomId: string;
  qty: string;
  baseQty: string;
  conversionFactor: string;
  billedBaseQty: string;
  unitCost: string;
  product: { id: string; sku: string; name: string };
  uom: { id: string; code: string; name: string };
}

export interface GoodsReceiptItem {
  id: string;
  number: string;
  date: string;
  status: string;
  supplierDeliveryNo: string | null;
  notes: string | null;
  purchaseOrder: { id: string; number: string; supplierId: string };
  warehouse: { id: string; code: string; name: string };
  lines: GoodsReceiptLineView[];
}

interface DraftLine {
  purchaseOrderLineId: string;
  label: string;
  uomCode: string;
  remaining: number;
  qty: string;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function GoodsReceiptsPage(): ReactNode {
  const { t, bi } = useT();
  const lp = useListParams({ sortOrder: 'desc' });
  const qc = useQueryClient();
  const statusFilter = lp.get('status');

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedPoId, setSelectedPoId] = useState('');
  const [date, setDate] = useState(todayIso());
  const [supplierDeliveryNo, setSupplierDeliveryNo] = useState('');
  const [notes, setNotes] = useState('');
  const [draftLines, setDraftLines] = useState<DraftLine[]>([]);
  const [viewing, setViewing] = useState<GoodsReceiptItem | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    doc: GoodsReceiptItem;
    action: 'post' | 'cancel' | 'delete';
  } | null>(null);

  const listQuery = useQuery({
    queryKey: ['goods-receipts', 'list', lp.page, lp.limit, lp.search, lp.sortOrder, statusFilter],
    queryFn: ({ signal }) =>
      apiList<GoodsReceiptItem>(
        '/goods-receipts',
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

  const openPosQuery = useQuery({
    queryKey: ['purchase-orders', 'receivable'],
    enabled: createOpen,
    queryFn: async () => {
      const [approved, partial] = await Promise.all([
        apiList<PurchaseOrderItem>('/purchase-orders', { limit: 100, status: 'APPROVED' }),
        apiList<PurchaseOrderItem>('/purchase-orders', { limit: 100, status: 'PARTIALLY_RECEIVED' }),
      ]);
      return [...approved.items, ...partial.items];
    },
  });

  const invalidate = (): void => {
    void qc.invalidateQueries({ queryKey: ['goods-receipts'] });
    void qc.invalidateQueries({ queryKey: ['purchase-orders'] });
    void qc.invalidateQueries({ queryKey: ['inventory'] });
  };

  const handleSelectPo = (poId: string): void => {
    setSelectedPoId(poId);
    const po = (openPosQuery.data ?? []).find((p) => p.id === poId);
    if (!po) {
      setDraftLines([]);
      return;
    }
    setDraftLines(
      po.lines
        .map((l) => {
          const remaining = Math.max(
            0,
            (Number(l.baseQty) - Number(l.receivedBaseQty)) / (Number(l.conversionFactor) || 1),
          );
          return {
            purchaseOrderLineId: l.id,
            label: `${l.product.sku} — ${l.product.name}`,
            uomCode: l.uom.code,
            remaining,
            qty: remaining > 0 ? String(remaining) : '0',
          };
        })
        .filter((l) => l.remaining > 0),
    );
  };

  const createMutation = useMutation({
    mutationFn: () => {
      const lines = draftLines
        .filter((l) => Number(l.qty) > 0)
        .map((l) => ({ purchaseOrderLineId: l.purchaseOrderLineId, qty: l.qty }));
      return apiPost<GoodsReceiptItem>('/goods-receipts', {
        purchaseOrderId: selectedPoId,
        date,
        supplierDeliveryNo: supplierDeliveryNo.trim() || undefined,
        notes: notes.trim() || undefined,
        lines,
      });
    },
    onSuccess: () => {
      toast.success(bi('Penerimaan barang (GRN) berhasil dibuat', 'Goods receipt (GRN) created'));
      setCreateOpen(false);
      setSelectedPoId('');
      setDraftLines([]);
      setSupplierDeliveryNo('');
      setNotes('');
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal membuat GRN', 'Failed to create GRN')),
  });

  const actionMutation = useMutation({
    mutationFn: async ({ doc, action }: { doc: GoodsReceiptItem; action: 'post' | 'cancel' | 'delete' }) => {
      if (action === 'delete') return apiDelete(`/goods-receipts/${doc.id}`);
      return apiPost(`/goods-receipts/${doc.id}/${action}`);
    },
    onSuccess: (_d, vars) => {
      const label = {
        post: bi('diposting (stok & jurnal bertambah)', 'posted (stock & journal updated)'),
        cancel: bi('dibatalkan', 'cancelled'),
        delete: bi('dihapus', 'deleted'),
      }[vars.action];
      toast.success(bi(`GRN ${vars.doc.number} berhasil ${label}`, `GRN ${vars.doc.number} ${label}`));
      setConfirmAction(null);
      setViewing(null);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal memproses GRN', 'Failed to process GRN')),
  });

  const columns: ColumnDef<GoodsReceiptItem>[] = [
    {
      accessorKey: 'number',
      header: bi('Nomor GRN', 'GRN Number'),
      cell: ({ row }) => <span className="font-mono text-xs font-semibold">{row.original.number}</span>,
    },
    {
      accessorKey: 'date',
      header: t('common.date'),
      cell: ({ row }) => formatDate(row.original.date),
    },
    {
      accessorKey: 'purchaseOrder.number',
      header: bi('Referensi PO', 'PO Reference'),
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.purchaseOrder.number}</span>,
    },
    {
      accessorKey: 'warehouse.name',
      header: t('common.warehouse'),
      cell: ({ row }) => `${row.original.warehouse.code} — ${row.original.warehouse.name}`,
    },
    {
      accessorKey: 'supplierDeliveryNo',
      header: bi('No. SJ Supplier', 'Supplier DO No.'),
      cell: ({ row }) => row.original.supplierDeliveryNo || '-',
    },
    {
      accessorKey: 'status',
      header: t('common.status'),
      cell: ({ row }) => <DocStatusBadge status={row.original.status} />,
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
              <PermissionGate permission="purchasing.receive">
                <Button size="icon" variant="ghost" title={bi('Posting GRN', 'Post GRN')} onClick={() => setConfirmAction({ doc, action: 'post' })}>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                </Button>
                <Button size="icon" variant="ghost" title={t('common.delete')} onClick={() => setConfirmAction({ doc, action: 'delete' })}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </PermissionGate>
            )}
            {(doc.status === 'DRAFT' || doc.status === 'POSTED') && (
              <PermissionGate permission="purchasing.receive">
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
        title={t('purch.grn.title')}
        description={t('purch.grn.desc')}
        actions={
          <PermissionGate permission="purchasing.receive">
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              {t('purch.grn.add')}
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder={bi('Cari nomor GRN...', 'Search GRN number...')}
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label={bi('Filter status', 'Filter status')} className="w-44" value={statusFilter} onChange={(e) => lp.setParam('status', e.target.value)}>
          <option value="">{bi('Semua Status', 'All Statuses')}</option>
          <option value="DRAFT">{t('status.DRAFT')}</option>
          <option value="POSTED">{t('status.POSTED')}</option>
          <option value="CANCELLED">{t('status.CANCELLED')}</option>
        </Select>
      </DataTableToolbar>

      <DataTable
        label={bi('Tabel Penerimaan Barang', 'Goods receipts table')}
        columns={columns}
        data={listQuery.data?.items ?? []}
        meta={listQuery.data?.meta}
        isLoading={listQuery.isLoading}
        onPageChange={lp.setPage}
        hasActiveFilter={lp.hasActiveFilter}
        onResetFilter={lp.resetAll}
        emptyTitle={bi('Belum ada penerimaan barang', 'No goods receipts yet')}
        emptyDescription={bi('Buat GRN dari Purchase Order yang sudah disetujui.', 'Create a GRN from an approved Purchase Order.')}
      />

      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title={bi('Buat Penerimaan Barang (GRN)', 'Create Goods Receipt (GRN)')} size="lg">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="grn-po" label="Purchase Order" required>
              <Select id="grn-po" value={selectedPoId} onChange={(e) => handleSelectPo(e.target.value)}>
                <option value="">{bi('— Pilih PO Disetujui —', '— Select Approved PO —')}</option>
                {(openPosQuery.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.number} — {p.supplier.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="grn-date" label={bi('Tanggal Terima', 'Receipt Date')} required>
              <Input id="grn-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </FormField>
            <FormField id="grn-sj" label={bi('No. Surat Jalan Supplier', 'Supplier Delivery Note No.')}>
              <Input id="grn-sj" value={supplierDeliveryNo} onChange={(e) => setSupplierDeliveryNo(e.target.value)} />
            </FormField>
            <FormField id="grn-notes" label={t('common.notes')}>
              <Textarea id="grn-notes" rows={1} value={notes} onChange={(e) => setNotes(e.target.value)} />
            </FormField>
          </div>

          {draftLines.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium text-fg">{bi('Item Diterima', 'Received Items')}</p>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-fg-muted">
                    <th className="py-1.5">{t('common.product')}</th>
                    <th className="py-1.5 text-right">{bi('Sisa PO', 'PO Remaining')}</th>
                    <th className="py-1.5 text-right w-32">{bi('Qty Terima', 'Receive Qty')}</th>
                  </tr>
                </thead>
                <tbody>
                  {draftLines.map((line, i) => (
                    <tr key={line.purchaseOrderLineId} className="border-b border-border/60">
                      <td className="py-2">
                        {line.label} ({line.uomCode})
                      </td>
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
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              disabled={!selectedPoId || draftLines.every((l) => Number(l.qty) <= 0)}
              loading={createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              {bi('Simpan Draft GRN', 'Save GRN Draft')}
            </Button>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog open={Boolean(viewing)} onClose={() => setViewing(null)} title={viewing ? `${t('common.detail')} ${viewing.number}` : ''} size="lg">
        {viewing && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-md bg-surface-subtle p-3">
              <div>
                <p className="text-xs text-fg-muted">{bi('Referensi PO', 'PO Reference')}</p>
                <p className="font-mono font-medium">{viewing.purchaseOrder.number}</p>
              </div>
              <div>
                <p className="text-xs text-fg-muted">{bi('Gudang & Status', 'Warehouse & Status')}</p>
                <div className="flex items-center gap-2">
                  <span>{viewing.warehouse.name}</span>
                  <DocStatusBadge status={viewing.status} />
                </div>
              </div>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-fg-muted">
                  <th className="py-2">{t('common.product')}</th>
                  <th className="py-2 text-right">{bi('Qty Terima', 'Received Qty')}</th>
                  <th className="py-2 text-right">{bi('Sudah Ditagih', 'Billed Qty')}</th>
                  <th className="py-2 text-right">{bi('HPP Satuan', 'Unit Cost')}</th>
                </tr>
              </thead>
              <tbody>
                {viewing.lines.map((l) => (
                  <tr key={l.id} className="border-b border-border/60">
                    <td className="py-2">
                      <span className="font-mono">{l.product.sku}</span> — {l.product.name} ({l.uom.code})
                    </td>
                    <td className="py-2 text-right font-mono">{formatNumber(l.qty)}</td>
                    <td className="py-2 text-right font-mono">
                      {formatNumber(Number(l.billedBaseQty) / (Number(l.conversionFactor) || 1))}
                    </td>
                    <td className="py-2 text-right font-mono">{formatCurrency(l.unitCost)}</td>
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
        confirmLabel={confirmAction ? { post: t('common.post'), cancel: t('common.cancel'), delete: t('common.delete') }[confirmAction.action] : t('common.yes')}
        title={
          confirmAction
            ? `${{ post: t('common.post'), cancel: t('common.cancel'), delete: t('common.delete') }[confirmAction.action]} ${confirmAction.doc.number}?`
            : ''
        }
        description={bi('Posting GRN akan langsung menambah saldo stok dan membuat jurnal persediaan.', 'Posting GRN will immediately add stock balance and create inventory journal entries.')}
      />
    </div>
  );
}
