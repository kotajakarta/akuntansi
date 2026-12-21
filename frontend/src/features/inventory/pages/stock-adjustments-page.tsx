import { useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Check, Eye, Plus, Send, Trash2, X, XCircle } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { vmsg } from '@/lib/i18n/validation';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableToolbar, useListParams } from '@/components/data-table/data-table-toolbar';
import { PageHeader } from '@/components/layout/page-header';
import { DocStatusBadge } from '@/components/shared/doc-status-badge';
import { FormField, PermissionGate } from '@/components/shared/shared';
import { TranslateInputButton, TranslatedOption, TranslatedText } from '@/components/shared/translated-text';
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
  productId: z.string().min(1, vmsg('Produk wajib dipilih', 'Product is required')),
  countedQty: z.string().regex(/^\d{1,14}(\.\d{1,4})?$/, vmsg('Qty fisik harus ≥ 0', 'Physical qty must be ≥ 0')),
  unitCost: z
    .string()
    .regex(/^(\d{1,15}(\.\d{1,4})?)?$/, vmsg('HPP harus angka ≥ 0', 'COGS must be a number ≥ 0'))
    .optional(),
});

const adjustmentSchema = z.object({
  warehouseId: z.string().min(1, vmsg('Gudang wajib dipilih', 'Warehouse is required')),
  date: z.string().min(10, vmsg('Tanggal wajib diisi', 'Date is required')),
  reason: z.string().trim().min(1, vmsg('Alasan wajib diisi', 'Reason is required')).max(500),
  notes: z.string().max(1000).optional(),
  lines: z.array(lineSchema).min(1, vmsg('Minimal 1 baris produk', 'At least 1 product line')),
});

type AdjustmentForm = z.infer<typeof adjustmentSchema>;

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function StockAdjustmentsPage(): ReactNode {
  const { t, bi } = useT();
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
      toast.success(bi('Dokumen stock opname berhasil dibuat', 'Stock adjustment created'));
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
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal membuat stock opname', 'Failed to create stock adjustment')),
  });

  const actionMutation = useMutation({
    mutationFn: async ({ doc, action }: { doc: StockAdjustmentItem; action: 'submit' | 'approve' | 'cancel' | 'delete' }) => {
      if (action === 'delete') return apiDelete(`/stock-adjustments/${doc.id}`);
      return apiPost(`/stock-adjustments/${doc.id}/${action}`);
    },
    onSuccess: (_data, vars) => {
      const label = {
        submit: bi('diajukan', 'submitted'),
        approve: bi('disetujui & diposting', 'approved & posted'),
        cancel: bi('dibatalkan', 'cancelled'),
        delete: bi('dihapus', 'deleted'),
      }[vars.action];
      toast.success(bi(`Stock opname ${vars.doc.number} berhasil ${label}`, `Stock adjustment ${vars.doc.number} ${label}`));
      setConfirmAction(null);
      setViewing(null);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal memproses dokumen', 'Failed to process document')),
  });

  const rejectMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiPost(`/stock-adjustments/${id}/reject`, { reason: reason.trim() || undefined }),
    onSuccess: () => {
      toast.success(bi('Dokumen stock opname ditolak', 'Stock adjustment rejected'));
      setRejecting(null);
      setRejectReason('');
      setViewing(null);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menolak dokumen', 'Failed to reject document')),
  });

  const columns: ColumnDef<StockAdjustmentItem>[] = [
    {
      accessorKey: 'number',
      header: bi('Nomor', 'Number'),
      cell: ({ row }) => <span className="font-mono text-xs font-semibold">{row.original.number}</span>,
    },
    {
      accessorKey: 'date',
      header: t('common.date'),
      cell: ({ row }) => formatDate(row.original.date),
    },
    {
      accessorKey: 'warehouse.name',
      header: t('common.warehouse'),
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
      header: bi('Item', 'Items'),
      meta: { align: 'right' },
      cell: ({ row }) => `${row.original.lines.length} ${t('common.lines')}`,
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
              <PermissionGate permission="inventory.adjust">
                <Button size="icon" variant="ghost" title={t('common.submit')} onClick={() => setConfirmAction({ doc, action: 'submit' })}>
                  <Send className="h-4 w-4 text-primary" />
                </Button>
                <Button size="icon" variant="ghost" title={t('common.delete')} onClick={() => setConfirmAction({ doc, action: 'delete' })}>
                  <Trash2 className="h-4 w-4 text-danger" />
                </Button>
              </PermissionGate>
            )}
            {doc.status === 'SUBMITTED' && (
              <PermissionGate permission="inventory.approve">
                <Button size="icon" variant="ghost" title={t('common.approve')} onClick={() => setConfirmAction({ doc, action: 'approve' })}>
                  <Check className="h-4 w-4 text-emerald-600" />
                </Button>
                <Button size="icon" variant="ghost" title={t('common.reject')} onClick={() => setRejecting(doc)}>
                  <XCircle className="h-4 w-4 text-danger" />
                </Button>
              </PermissionGate>
            )}
            {(doc.status === 'DRAFT' || doc.status === 'SUBMITTED') && (
              <PermissionGate permission="inventory.adjust">
                <Button size="icon" variant="ghost" title={t('common.cancel')} onClick={() => setConfirmAction({ doc, action: 'cancel' })}>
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
        searchPlaceholder={bi('Cari nomor dokumen...', 'Search document number...')}
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label={bi('Filter status', 'Status filter')} className="w-44" value={statusFilter} onChange={(e) => lp.setParam('status', e.target.value)}>
          <option value="">{t('common.allStatus')}</option>
          <option value="DRAFT">{t('status.DRAFT')}</option>
          <option value="SUBMITTED">{t('status.SUBMITTED')}</option>
          <option value="APPROVED">{t('status.APPROVED')}</option>
          <option value="REJECTED">{t('status.REJECTED')}</option>
          <option value="CANCELLED">{t('status.CANCELLED')}</option>
        </Select>
        <Select aria-label={bi('Filter gudang', 'Warehouse filter')} className="w-48" value={warehouseFilter} onChange={(e) => lp.setParam('warehouseId', e.target.value)}>
          <option value="">{t('common.allWarehouses')}</option>
          {(warehousesQuery.data?.items ?? []).map((w) => (
            <TranslatedOption key={w.id} value={w.id} prefix={`${w.code} — `} text={w.name} />
          ))}
        </Select>
      </DataTableToolbar>

      <DataTable
        label={t('inv.adjustments.title')}
        columns={columns}
        data={listQuery.data?.items ?? []}
        meta={listQuery.data?.meta}
        isLoading={listQuery.isLoading}
        onPageChange={lp.setPage}
        hasActiveFilter={lp.hasActiveFilter}
        onResetFilter={lp.resetAll}
        emptyTitle={bi('Belum ada stock opname', 'No stock adjustments yet')}
        emptyDescription={bi('Buat dokumen penyesuaian stok untuk menyelaraskan stok fisik dan sistem.', 'Create a stock adjustment to reconcile physical counts with system balances.')}
      />

      {/* Modal Buat Stock Opname */}
      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title={t('inv.adjustments.add')} size="lg">
        <form onSubmit={form.handleSubmit((v) => createMutation.mutate(v))} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="adj-warehouse" label={t('common.warehouse')} required error={form.formState.errors.warehouseId?.message}>
              <Select id="adj-warehouse" {...form.register('warehouseId')}>
                <option value="">{t('common.selectWarehouse')}</option>
                {(warehousesQuery.data?.items ?? []).map((w) => (
                  <TranslatedOption key={w.id} value={w.id} prefix={`${w.code} — `} text={w.name} />
                ))}
              </Select>
            </FormField>
            <FormField id="adj-date" label={t('common.date')} required error={form.formState.errors.date?.message}>
              <Input id="adj-date" type="date" {...form.register('date')} />
            </FormField>
          </div>
          <FormField id="adj-reason" label={t('common.reason')} required error={form.formState.errors.reason?.message}>
            <div className="flex items-center gap-2">
              <Input id="adj-reason" placeholder={bi('Contoh: Stock opname bulanan gudang utama', 'e.g. Monthly stock count at main warehouse')} {...form.register('reason')} />
              <TranslateInputButton
                value={form.watch('reason')}
                onTranslated={(val) => form.setValue('reason', val, { shouldDirty: true })}
              />
            </div>
          </FormField>
          <FormField id="adj-notes" label={t('common.notes')} error={form.formState.errors.notes?.message}>
            <Textarea id="adj-notes" rows={2} {...form.register('notes')} />
          </FormField>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-text-primary">{t('common.lines')}</span>
              <Button type="button" size="sm" variant="secondary" onClick={() => append({ productId: '', countedQty: '0', unitCost: '' })}>
                <Plus className="h-3.5 w-3.5" />
                {t('common.addLine')}
              </Button>
            </div>
            <div className="space-y-2">
              {fields.map((field, idx) => (
                <div key={field.id} className="grid grid-cols-12 gap-2 rounded-lg border border-border p-2.5">
                  <div className="col-span-6">
                    <Select aria-label={t('common.product')} {...form.register(`lines.${idx}.productId`)}>
                      <option value="">{t('common.selectProduct')}</option>
                      {(productsQuery.data?.items ?? []).map((p) => (
                        <TranslatedOption key={p.id} value={p.id} prefix={`${p.sku} — `} text={p.name} />
                      ))}
                    </Select>
                  </div>
                  <div className="col-span-3">
                    <Input placeholder={bi('Qty Fisik', 'Counted Qty')} {...form.register(`lines.${idx}.countedQty`)} />
                  </div>
                  <div className="col-span-2">
                    <Input placeholder={bi('HPP (opsional)', 'Cost (optional)')} {...form.register(`lines.${idx}.unitCost`)} />
                  </div>
                  <div className="col-span-1 flex items-center justify-end">
                    <Button type="button" size="icon" variant="ghost" disabled={fields.length <= 1} onClick={() => remove(idx)}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              {t('common.saveDraft')}
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* Modal Detail */}
      <ModalDialog open={Boolean(viewing)} onClose={() => setViewing(null)} title={viewing ? `${t('common.detail')} ${viewing.number}` : ''} size="lg">
        {viewing && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-surface-subtle p-3">
              <div>
                <p className="text-xs text-fg-muted">{t('common.warehouse')}</p>
                <p className="font-medium">
                  {viewing.warehouse.code} — {viewing.warehouse.name}
                </p>
              </div>
              <div>
                <p className="text-xs text-fg-muted">{t('common.date')} & {t('common.status')}</p>
                <div className="flex items-center gap-2">
                  <span>{formatDate(viewing.date)}</span>
                  <DocStatusBadge status={viewing.status} />
                </div>
              </div>
              <div className="col-span-2">
                <p className="text-xs text-fg-muted">{t('common.reason')}</p>
                <p><TranslatedText text={viewing.reason} /></p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-fg-muted">
                    <th className="py-2">{t('common.product')}</th>
                    <th className="py-2 text-right">{bi('Qty Sistem', 'System Qty')}</th>
                    <th className="py-2 text-right">{bi('Qty Fisik', 'Counted Qty')}</th>
                    <th className="py-2 text-right">{bi('Selisih', 'Diff')}</th>
                    <th className="py-2 text-right">{bi('HPP', 'Cost')}</th>
                  </tr>
                </thead>
                <tbody>
                  {viewing.lines.map((l) => (
                    <tr key={l.id} className="border-b border-border/60">
                      <td className="py-2">
                        <span className="font-mono">{l.product.sku}</span> — <TranslatedText text={l.product.name} />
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
      <ModalDialog open={Boolean(rejecting)} onClose={() => setRejecting(null)} title={`${t('common.reject')} ${rejecting?.number ?? ''}`} size="sm">
        <div className="space-y-4">
          <FormField id="adj-reject-reason" label={bi('Alasan Penolakan', 'Rejection Reason')}>
            <Textarea id="adj-reject-reason" rows={3} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder={bi('Opsional...', 'Optional...')} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRejecting(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="destructive"
              loading={rejectMutation.isPending}
              onClick={() => rejecting && rejectMutation.mutate({ id: rejecting.id, reason: rejectReason })}
            >
              {bi('Tolak Dokumen', 'Reject Document')}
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
        confirmLabel={confirmAction ? { submit: t('common.submit'), approve: t('common.approve'), cancel: t('common.cancel'), delete: t('common.delete') }[confirmAction.action] : t('common.yes')}
        title={
          confirmAction
            ? `${{ submit: t('common.submit'), approve: bi('Setujui & Posting', 'Approve & Post'), cancel: t('common.cancel'), delete: t('common.delete') }[confirmAction.action]} ${confirmAction.doc.number}?`
            : ''
        }
        description="Pastikan data opname sudah benar sebelum memproses status dokumen."
      />
    </div>
  );
}
