import { useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Check, Eye, Plus, Send, Trash2, X, XCircle } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableToolbar, useListParams } from '@/components/data-table/data-table-toolbar';
import { PageHeader } from '@/components/layout/page-header';
import { DocStatusBadge } from '@/components/shared/doc-status-badge';
import { FormField, PermissionGate } from '@/components/shared/shared';
import { TranslatedText, TranslateInputButton } from '@/components/shared/translated-text';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { ApiError, apiDelete, apiList, apiPost } from '@/lib/api-client';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';

interface AdjustmentLine {
  id: string;
  productId: string;
  systemQty: string;
  countedQty: string;
  differenceQty: string;
  unitCost: string;
  product: { id: string; sku: string; name: string; baseUom: { code: string } };
}

interface StockAdjustmentItem {
  id: string;
  number: string;
  date: string;
  status: string;
  reason: string;
  notes: string | null;
  warehouse: { id: string; code: string; name: string };
  lines: AdjustmentLine[];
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

const lineSchema = z.object({
  productId: z.string().min(1, 'Produk wajib dipilih'),
  countedQty: z.string().regex(/^\d{1,14}(\.\d{1,4})?$/, 'Qty fisik harus ≥ 0'),
  unitCost: z
    .string()
    .regex(/^(\d{1,15}(\.\d{1,4})?)?$/, 'HPP harus angka ≥ 0')
    .optional(),
});

const adjustmentSchema = z.object({
  warehouseId: z.string().min(1, 'Gudang wajib dipilih'),
  date: z.string().min(10, 'Tanggal wajib diisi'),
  reason: z.string().trim().min(1, 'Alasan wajib diisi').max(500),
  notes: z.string().max(1000).optional(),
  lines: z.array(lineSchema).min(1, 'Minimal 1 baris produk'),
});

type AdjustmentForm = z.infer<typeof adjustmentSchema>;

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function StockAdjustmentsPage(): ReactNode {
  const { t } = useT();
  const lp = useListParams({ sortOrder: 'desc' });
  const qc = useQueryClient();
  const statusFilter = lp.get('status');
  const warehouseFilter = lp.get('warehouseId');

  const [createOpen, setCreateOpen] = useState(false);
  const [viewing, setViewing] = useState<StockAdjustmentItem | null>(null);
  const [rejecting, setRejecting] = useState<StockAdjustmentItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [confirmAction, setConfirmAction] = useState<{
    doc: StockAdjustmentItem;
    action: 'submit' | 'approve' | 'cancel' | 'delete';
  } | null>(null);

  const listQuery = useQuery({
    queryKey: ['stock-adjustments', 'list', lp.page, lp.limit, lp.search, lp.sortOrder, statusFilter, warehouseFilter],
    queryFn: ({ signal }) =>
      apiList<StockAdjustmentItem>(
        '/stock-adjustments',
        {
          page: lp.page,
          limit: lp.limit,
          search: lp.search || undefined,
          sortOrder: lp.sortOrder,
          status: statusFilter || undefined,
          warehouseId: warehouseFilter || undefined,
        },
        signal,
      ),
  });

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

  const form = useForm<AdjustmentForm>({
    resolver: zodResolver(adjustmentSchema),
    defaultValues: {
      warehouseId: '',
      date: todayIso(),
      reason: '',
      notes: '',
      lines: [{ productId: '', countedQty: '0', unitCost: '' }],
    },
  });

  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'lines' });

  const invalidate = (): void => {
    void qc.invalidateQueries({ queryKey: ['stock-adjustments'] });
    void qc.invalidateQueries({ queryKey: ['inventory'] });
  };

  const createMutation = useMutation({
    mutationFn: (v: AdjustmentForm) =>
      apiPost<StockAdjustmentItem>('/stock-adjustments', {
        warehouseId: v.warehouseId,
        date: v.date,
        reason: v.reason.trim(),
        notes: v.notes?.trim() || undefined,
        lines: v.lines.map((l) => ({
          productId: l.productId,
          countedQty: l.countedQty,
          unitCost: l.unitCost?.trim() ? l.unitCost.trim() : undefined,
        })),
      }),
    onSuccess: () => {
      toast.success('Dokumen stock opname berhasil dibuat');
      setCreateOpen(false);
      form.reset({
        warehouseId: '',
        date: todayIso(),
        reason: '',
        notes: '',
        lines: [{ productId: '', countedQty: '0', unitCost: '' }],
      });
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal membuat stock opname'),
  });

  const actionMutation = useMutation({
    mutationFn: async ({ doc, action }: { doc: StockAdjustmentItem; action: 'submit' | 'approve' | 'cancel' | 'delete' }) => {
      if (action === 'delete') return apiDelete(`/stock-adjustments/${doc.id}`);
      return apiPost(`/stock-adjustments/${doc.id}/${action}`);
    },
    onSuccess: (_data, vars) => {
      const label = { submit: 'diajukan', approve: 'disetujui & diposting', cancel: 'dibatalkan', delete: 'dihapus' }[vars.action];
      toast.success(`Stock opname ${vars.doc.number} berhasil ${label}`);
      setConfirmAction(null);
      setViewing(null);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal memproses dokumen'),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiPost(`/stock-adjustments/${id}/reject`, { reason: reason.trim() || undefined }),
    onSuccess: () => {
      toast.success('Dokumen stock opname ditolak');
      setRejecting(null);
      setRejectReason('');
      setViewing(null);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal menolak dokumen'),
  });

  const columns: ColumnDef<StockAdjustmentItem>[] = [
    {
      accessorKey: 'number',
      header: 'Nomor',
      cell: ({ row }) => <span className="font-mono text-xs font-semibold">{row.original.number}</span>,
    },
    {
      accessorKey: 'date',
      header: 'Tanggal',
      cell: ({ row }) => formatDate(row.original.date),
    },
    {
      accessorKey: 'warehouse.name',
      header: 'Gudang',
      cell: ({ row }) => `${row.original.warehouse.code} — ${row.original.warehouse.name}`,
    },
    {
      accessorKey: 'reason',
      header: t('common.reason'),
      cell: ({ row }) => (
        <span className="line-clamp-1 max-w-xs">
          <TranslatedText text={row.original.reason} />
        </span>
      ),
    },
    {
      id: 'lineCount',
      header: 'Item',
      meta: { align: 'right' },
      cell: ({ row }) => `${row.original.lines.length} baris`,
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
              <PermissionGate permission="inventory.adjust">
                <Button size="icon" variant="ghost" title="Ajukan" onClick={() => setConfirmAction({ doc, action: 'submit' })}>
                  <Send className="h-4 w-4 text-primary" />
                </Button>
                <Button size="icon" variant="ghost" title="Hapus" onClick={() => setConfirmAction({ doc, action: 'delete' })}>
                  <Trash2 className="h-4 w-4 text-danger" />
                </Button>
              </PermissionGate>
            )}
            {doc.status === 'SUBMITTED' && (
              <PermissionGate permission="inventory.approve">
                <Button size="icon" variant="ghost" title="Setujui" onClick={() => setConfirmAction({ doc, action: 'approve' })}>
                  <Check className="h-4 w-4 text-emerald-600" />
                </Button>
                <Button size="icon" variant="ghost" title="Tolak" onClick={() => setRejecting(doc)}>
                  <XCircle className="h-4 w-4 text-danger" />
                </Button>
              </PermissionGate>
            )}
            {(doc.status === 'DRAFT' || doc.status === 'SUBMITTED') && (
              <PermissionGate permission="inventory.adjust">
                <Button size="icon" variant="ghost" title="Batalkan" onClick={() => setConfirmAction({ doc, action: 'cancel' })}>
                  <X className="h-4 w-4 text-text-muted" />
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
        title={t('inv.adjustments.title')}
        description={t('inv.adjustments.desc')}
        actions={
          <PermissionGate permission="inventory.adjust">
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              {t('inv.adjustments.add')}
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder="Cari nomor dokumen..."
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label="Filter status" className="w-44" value={statusFilter} onChange={(e) => lp.setParam('status', e.target.value)}>
          <option value="">Semua Status</option>
          <option value="DRAFT">Draft</option>
          <option value="SUBMITTED">Menunggu Persetujuan</option>
          <option value="APPROVED">Disetujui</option>
          <option value="REJECTED">Ditolak</option>
          <option value="CANCELLED">Dibatalkan</option>
        </Select>
        <Select aria-label="Filter gudang" className="w-48" value={warehouseFilter} onChange={(e) => lp.setParam('warehouseId', e.target.value)}>
          <option value="">Semua Gudang</option>
          {(warehousesQuery.data?.items ?? []).map((w) => (
            <option key={w.id} value={w.id}>
              {w.code} — {w.name}
            </option>
          ))}
        </Select>
      </DataTableToolbar>

      <DataTable
        label="Tabel Stock Opname"
        columns={columns}
        data={listQuery.data?.items ?? []}
        meta={listQuery.data?.meta}
        isLoading={listQuery.isLoading}
        onPageChange={lp.setPage}
        hasActiveFilter={lp.hasActiveFilter}
        onResetFilter={lp.resetAll}
        emptyTitle="Belum ada stock opname"
        emptyDescription="Buat dokumen penyesuaian stok untuk menyelaraskan stok fisik dan sistem."
      />

      {/* Modal Buat Stock Opname */}
      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title="Buat Stock Opname" size="lg">
        <form onSubmit={form.handleSubmit((v) => createMutation.mutate(v))} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="adj-warehouse" label="Gudang" required error={form.formState.errors.warehouseId?.message}>
              <Select id="adj-warehouse" {...form.register('warehouseId')}>
                <option value="">— Pilih Gudang —</option>
                {(warehousesQuery.data?.items ?? []).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="adj-date" label="Tanggal" required error={form.formState.errors.date?.message}>
              <Input id="adj-date" type="date" {...form.register('date')} />
            </FormField>
          </div>
          <FormField id="adj-reason" label={t('common.reason')} required error={form.formState.errors.reason?.message}>
            <div className="flex items-center gap-2">
              <Input id="adj-reason" placeholder="Contoh: Stock opname bulanan gudang utama" {...form.register('reason')} />
              <TranslateInputButton
                value={form.watch('reason')}
                onTranslated={(val) => form.setValue('reason', val, { shouldDirty: true })}
              />
            </div>
          </FormField>
          <FormField id="adj-notes" label="Catatan" error={form.formState.errors.notes?.message}>
            <Textarea id="adj-notes" rows={2} {...form.register('notes')} />
          </FormField>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-text-primary">Baris Produk</span>
              <Button type="button" size="sm" variant="secondary" onClick={() => append({ productId: '', countedQty: '0', unitCost: '' })}>
                <Plus className="h-3.5 w-3.5" />
                Tambah Baris
              </Button>
            </div>
            <div className="space-y-2">
              {fields.map((field, idx) => (
                <div key={field.id} className="grid grid-cols-12 gap-2 rounded-lg border border-border p-2.5">
                  <div className="col-span-6">
                    <Select aria-label="Produk" {...form.register(`lines.${idx}.productId`)}>
                      <option value="">— Pilih Produk —</option>
                      {(productsQuery.data?.items ?? []).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.sku} — {p.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="col-span-3">
                    <Input placeholder="Qty Fisik" {...form.register(`lines.${idx}.countedQty`)} />
                  </div>
                  <div className="col-span-2">
                    <Input placeholder="HPP (opsional)" {...form.register(`lines.${idx}.unitCost`)} />
                  </div>
                  <div className="col-span-1 flex items-center justify-end">
                    <Button type="button" size="icon" variant="ghost" disabled={fields.length <= 1} onClick={() => remove(idx)}>
                      <Trash2 className="h-4 w-4 text-danger" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              Batal
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              Simpan Draft
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* Modal Detail */}
      <ModalDialog open={Boolean(viewing)} onClose={() => setViewing(null)} title={viewing ? `Detail ${viewing.number}` : ''} size="lg">
        {viewing && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-surface-muted p-3">
              <div>
                <p className="text-xs text-text-muted">Gudang</p>
                <p className="font-medium">
                  {viewing.warehouse.code} — {viewing.warehouse.name}
                </p>
              </div>
              <div>
                <p className="text-xs text-text-muted">Tanggal & Status</p>
                <div className="flex items-center gap-2">
                  <span>{formatDate(viewing.date)}</span>
                  <DocStatusBadge status={viewing.status} />
                </div>
              </div>
              <div className="col-span-2">
                <p className="text-xs text-text-muted">Alasan</p>
                <p>{viewing.reason}</p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-text-muted">
                    <th className="py-2">Produk</th>
                    <th className="py-2 text-right">Qty Sistem</th>
                    <th className="py-2 text-right">Qty Fisik</th>
                    <th className="py-2 text-right">Selisih</th>
                    <th className="py-2 text-right">HPP</th>
                  </tr>
                </thead>
                <tbody>
                  {viewing.lines.map((l) => (
                    <tr key={l.id} className="border-b border-border/60">
                      <td className="py-2">
                        <span className="font-mono">{l.product.sku}</span> — {l.product.name}
                      </td>
                      <td className="py-2 text-right font-mono">{formatNumber(l.systemQty)}</td>
                      <td className="py-2 text-right font-mono">{formatNumber(l.countedQty)}</td>
                      <td className="py-2 text-right font-mono font-semibold">{formatNumber(l.differenceQty)}</td>
                      <td className="py-2 text-right font-mono">{formatCurrency(l.unitCost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Modal Tolak */}
      <ModalDialog open={Boolean(rejecting)} onClose={() => setRejecting(null)} title={`Tolak ${rejecting?.number ?? ''}`} size="sm">
        <div className="space-y-4">
          <FormField id="adj-reject-reason" label="Alasan Penolakan">
            <Textarea id="adj-reject-reason" rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="Opsional..." />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRejecting(null)}>
              Batal
            </Button>
            <Button
              variant="destructive"
              loading={rejectMutation.isPending}
              onClick={() => rejecting && rejectMutation.mutate({ id: rejecting.id, reason: rejectReason })}
            >
              Tolak Dokumen
            </Button>
          </div>
        </div>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => confirmAction && actionMutation.mutate(confirmAction)}
        loading={actionMutation.isPending}
        destructive={confirmAction?.action === 'delete' || confirmAction?.action === 'cancel'}
        confirmLabel={confirmAction ? { submit: 'Ajukan', approve: 'Setujui', cancel: 'Batalkan', delete: 'Hapus' }[confirmAction.action] : 'Ya'}
        title={
          confirmAction
            ? `${{ submit: 'Ajukan', approve: 'Setujui & Posting', cancel: 'Batalkan', delete: 'Hapus' }[confirmAction.action]} ${confirmAction.doc.number}?`
            : ''
        }
        description="Pastikan data opname sudah benar sebelum memproses status dokumen."
      />
    </div>
  );
}
