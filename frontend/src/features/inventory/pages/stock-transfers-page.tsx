import { useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Eye, PackageCheck, Plus, Trash2, Truck, X } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { vmsg } from '@/lib/i18n/validation';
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
import { formatDate, formatNumber } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import { TranslatedOption } from '@/components/shared/translated-text';

interface TransferLine {
  id: string;
  productId: string;
  uomId: string;
  qty: string;
  baseQty: string;
  product: { id: string; sku: string; name: string };
  uom: { id: string; code: string; name: string };
}

interface StockTransferItem {
  id: string;
  number: string;
  date: string;
  status: string;
  notes: string | null;
  fromWarehouse: { id: string; code: string; name: string };
  toWarehouse: { id: string; code: string; name: string };
  lines: TransferLine[];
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
  baseUomId: string;
}

interface UomOption {
  id: string;
  code: string;
  name: string;
}

const transferLineSchema = z.object({
  productId: z.string().min(1, vmsg('Produk wajib dipilih', 'Product is required')),
  uomId: z.string().min(1, vmsg('Satuan wajib dipilih', 'Unit is required')),
  qty: z.string().regex(/^\d{1,14}(\.\d{1,4})?$/, vmsg('Qty harus > 0', 'Qty must be > 0')),
});

const transferSchema = z
  .object({
    fromWarehouseId: z.string().min(1, vmsg('Gudang asal wajib dipilih', 'Source warehouse is required')),
    toWarehouseId: z.string().min(1, vmsg('Gudang tujuan wajib dipilih', 'Destination warehouse is required')),
    date: z.string().min(10, vmsg('Tanggal wajib diisi', 'Date is required')),
    notes: z.string().max(1000).optional(),
    lines: z.array(transferLineSchema).min(1, vmsg('Minimal 1 baris produk', 'At least 1 product line')),
  })
  .refine((v) => v.fromWarehouseId !== v.toWarehouseId, {
    ...vmsg('Gudang tujuan harus berbeda dengan gudang asal', 'Destination warehouse must differ from source warehouse'),
    path: ['toWarehouseId'],
  });

type TransferForm = z.infer<typeof transferSchema>;

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function StockTransfersPage(): ReactNode {
  const { t, bi } = useT();
  const lp = useListParams({ sortOrder: 'desc' });
  const qc = useQueryClient();
  const statusFilter = lp.get('status');
  const warehouseFilter = lp.get('warehouseId');

  const [createOpen, setCreateOpen] = useState(false);
  const [viewing, setViewing] = useState<StockTransferItem | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    doc: StockTransferItem;
    action: 'ship' | 'receive' | 'cancel' | 'delete';
  } | null>(null);

  const listQuery = useQuery({
    queryKey: ['stock-transfers', 'list', lp.page, lp.limit, lp.search, lp.sortOrder, statusFilter, warehouseFilter],
    queryFn: ({ signal }) =>
      apiList<StockTransferItem>(
        '/stock-transfers',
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
    queryKey: ['products', 'options-with-uom'],
    queryFn: () => apiList<ProductOption>('/products', { limit: 100, isActive: true }),
    staleTime: 60_000,
  });

  const uomsQuery = useQuery({
    queryKey: ['uoms', 'options'],
    queryFn: () => apiList<UomOption>('/uoms', { limit: 100 }),
    staleTime: 60_000,
  });

  const form = useForm<TransferForm>({
    resolver: zodResolver(transferSchema),
    defaultValues: {
      fromWarehouseId: '',
      toWarehouseId: '',
      date: todayIso(),
      notes: '',
      lines: [{ productId: '', uomId: '', qty: '1' }],
    },
  });

  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'lines' });

  const invalidate = (): void => {
    void qc.invalidateQueries({ queryKey: ['stock-transfers'] });
    void qc.invalidateQueries({ queryKey: ['inventory'] });
  };

  const createMutation = useMutation({
    mutationFn: (v: TransferForm) =>
      apiPost<StockTransferItem>('/stock-transfers', {
        fromWarehouseId: v.fromWarehouseId,
        toWarehouseId: v.toWarehouseId,
        date: v.date,
        notes: v.notes?.trim() || undefined,
        lines: v.lines,
      }),
    onSuccess: () => {
      toast.success(bi('Dokumen transfer gudang berhasil dibuat', 'Stock transfer created'));
      setCreateOpen(false);
      form.reset({
        fromWarehouseId: '',
        toWarehouseId: '',
        date: todayIso(),
        notes: '',
        lines: [{ productId: '', uomId: '', qty: '1' }],
      });
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal membuat transfer gudang', 'Failed to create stock transfer')),
  });

  const actionMutation = useMutation({
    mutationFn: async ({ doc, action }: { doc: StockTransferItem; action: 'ship' | 'receive' | 'cancel' | 'delete' }) => {
      if (action === 'delete') return apiDelete(`/stock-transfers/${doc.id}`);
      return apiPost(`/stock-transfers/${doc.id}/${action}`);
    },
    onSuccess: (_data, vars) => {
      const label = {
        ship: bi('dikirim', 'shipped'),
        receive: bi('diterima', 'received'),
        cancel: bi('dibatalkan', 'cancelled'),
        delete: bi('dihapus', 'deleted'),
      }[vars.action];
      toast.success(bi(`Transfer ${vars.doc.number} berhasil ${label}`, `Transfer ${vars.doc.number} ${label}`));
      setConfirmAction(null);
      setViewing(null);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal memproses transfer', 'Failed to process transfer')),
  });

  const handleProductChange = (idx: number, productId: string): void => {
    form.setValue(`lines.${idx}.productId`, productId);
    const prod = (productsQuery.data?.items ?? []).find((p) => p.id === productId);
    if (prod?.baseUomId) {
      form.setValue(`lines.${idx}.uomId`, prod.baseUomId);
    }
  };

  const columns: ColumnDef<StockTransferItem>[] = [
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
      id: 'route',
      header: bi('Asal → Tujuan', 'Origin → Destination'),
      cell: ({ row }) => (
        <span className="text-sm">
          {row.original.fromWarehouse.code} → {row.original.toWarehouse.code}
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
              <PermissionGate permission="inventory.transfer">
                <Button size="icon" variant="ghost" title={t('common.ship')} onClick={() => setConfirmAction({ doc, action: 'ship' })}>
                  <Truck className="h-4 w-4 text-primary" />
                </Button>
                <Button size="icon" variant="ghost" title={t('common.delete')} onClick={() => setConfirmAction({ doc, action: 'delete' })}>
                  <Trash2 className="h-4 w-4 text-danger" />
                </Button>
              </PermissionGate>
            )}
            {doc.status === 'IN_TRANSIT' && (
              <PermissionGate permission="inventory.transfer">
                <Button size="icon" variant="ghost" title={bi('Terima di Tujuan', 'Receive at Destination')} onClick={() => setConfirmAction({ doc, action: 'receive' })}>
                  <PackageCheck className="h-4 w-4 text-emerald-600" />
                </Button>
              </PermissionGate>
            )}
            {(doc.status === 'DRAFT' || doc.status === 'IN_TRANSIT') && (
              <PermissionGate permission="inventory.transfer">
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
        title={t('inv.transfers.title')}
        description={t('inv.transfers.desc')}
        actions={
          <PermissionGate permission="inventory.transfer">
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              {t('inv.transfers.add')}
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder={bi('Cari nomor transfer...', 'Search transfer number...')}
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label={bi('Filter status', 'Status filter')} className="w-44" value={statusFilter} onChange={(e) => lp.setParam('status', e.target.value)}>
          <option value="">{t('common.allStatus')}</option>
          <option value="DRAFT">{t('status.DRAFT')}</option>
          <option value="IN_TRANSIT">{t('status.IN_TRANSIT')}</option>
          <option value="RECEIVED">{t('status.RECEIVED')}</option>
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
        label={t('inv.transfers.title')}
        columns={columns}
        data={listQuery.data?.items ?? []}
        meta={listQuery.data?.meta}
        isLoading={listQuery.isLoading}
        onPageChange={lp.setPage}
        hasActiveFilter={lp.hasActiveFilter}
        onResetFilter={lp.resetAll}
        emptyTitle={bi('Belum ada transfer gudang', 'No warehouse transfers yet')}
        emptyDescription={bi('Buat transfer baru untuk memindahkan stok dari satu gudang ke gudang lainnya.', 'Create a transfer to move stock between warehouses.')}
      />

      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title={t('inv.transfers.add')} size="lg">
        <form onSubmit={form.handleSubmit((v) => createMutation.mutate(v))} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField id="trf-from" label={bi('Gudang Asal', 'From Warehouse')} required error={form.formState.errors.fromWarehouseId?.message}>
              <Select id="trf-from" {...form.register('fromWarehouseId')}>
                <option value="">{bi('— Pilih Asal —', '— Select Source —')}</option>
                {(warehousesQuery.data?.items ?? []).map((w) => (
                  <TranslatedOption key={w.id} value={w.id} prefix={`${w.code} — `} text={w.name} />
                ))}
              </Select>
            </FormField>
            <FormField id="trf-to" label={bi('Gudang Tujuan', 'To Warehouse')} required error={form.formState.errors.toWarehouseId?.message}>
              <Select id="trf-to" {...form.register('toWarehouseId')}>
                <option value="">{bi('— Pilih Tujuan —', '— Select Destination —')}</option>
                {(warehousesQuery.data?.items ?? []).map((w) => (
                  <TranslatedOption key={w.id} value={w.id} prefix={`${w.code} — `} text={w.name} />
                ))}
              </Select>
            </FormField>
            <FormField id="trf-date" label={t('common.date')} required error={form.formState.errors.date?.message}>
              <Input id="trf-date" type="date" {...form.register('date')} />
            </FormField>
          </div>
          <FormField id="trf-notes" label={t('common.notes')} error={form.formState.errors.notes?.message}>
            <Textarea id="trf-notes" rows={2} {...form.register('notes')} />
          </FormField>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-fg">{t('common.lines')}</span>
              <Button type="button" size="sm" variant="secondary" onClick={() => append({ productId: '', uomId: '', qty: '1' })}>
                <Plus className="h-3.5 w-3.5" />
                {t('common.addLine')}
              </Button>
            </div>
            {fields.map((field, idx) => (
              <div key={field.id} className="grid grid-cols-12 gap-2 rounded-lg border border-border p-2.5">
                <div className="col-span-6">
                  <Select
                    aria-label={t('common.product')}
                    value={form.watch(`lines.${idx}.productId`)}
                    onChange={(e) => handleProductChange(idx, e.target.value)}
                  >
                    <option value="">{t('common.selectProduct')}</option>
                    {(productsQuery.data?.items ?? []).map((p) => (
                      <TranslatedOption key={p.id} value={p.id} prefix={`${p.sku} — `} text={p.name} />
                    ))}
                  </Select>
                </div>
                <div className="col-span-3">
                  <Select aria-label={t('common.unit')} {...form.register(`lines.${idx}.uomId`)}>
                    <option value="">{t('common.selectUnit')}</option>
                    {(uomsQuery.data?.items ?? []).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.code}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="col-span-2">
                  <Input placeholder="Qty" {...form.register(`lines.${idx}.qty`)} />
                </div>
                <div className="col-span-1 flex items-center justify-end">
                  <Button type="button" size="icon" variant="ghost" disabled={fields.length <= 1} onClick={() => remove(idx)}>
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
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

      <ModalDialog open={Boolean(viewing)} onClose={() => setViewing(null)} title={viewing ? `${t('common.detail')} ${viewing.number}` : ''} size="lg">
        {viewing && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-surface-subtle p-3">
              <div>
                <p className="text-xs text-fg-muted">{bi('Gudang Asal → Tujuan', 'Source → Destination')}</p>
                <p className="font-medium">
                  {viewing.fromWarehouse.code} ({viewing.fromWarehouse.name}) → {viewing.toWarehouse.code} ({viewing.toWarehouse.name})
                </p>
              </div>
              <div>
                <p className="text-xs text-fg-muted">{t('common.date')} & {t('common.status')}</p>
                <div className="flex items-center gap-2">
                  <span>{formatDate(viewing.date)}</span>
                  <DocStatusBadge status={viewing.status} />
                </div>
              </div>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-fg-muted">
                  <th className="py-2">{t('common.product')}</th>
                  <th className="py-2">{t('common.unit')}</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">{bi('Qty Dasar', 'Base Qty')}</th>
                </tr>
              </thead>
              <tbody>
                {viewing.lines.map((l) => (
                  <tr key={l.id} className="border-b border-border/60">
                    <td className="py-2">
                      <span className="font-mono">{l.product.sku}</span> — {l.product.name}
                    </td>
                    <td className="py-2">{l.uom.code}</td>
                    <td className="py-2 text-right font-mono">{formatNumber(l.qty)}</td>
                    <td className="py-2 text-right font-mono">{formatNumber(l.baseQty)}</td>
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
        destructive={confirmAction?.action === 'delete' || confirmAction?.action === 'cancel'}
        confirmLabel={confirmAction ? { ship: t('common.ship'), receive: t('common.receive'), cancel: t('common.cancel'), delete: t('common.delete') }[confirmAction.action] : t('common.yes')}
        title={
          confirmAction
            ? `${{ ship: t('common.ship'), receive: t('common.receive'), cancel: t('common.cancel'), delete: t('common.delete') }[confirmAction.action]} ${confirmAction.doc.number}?`
            : ''
        }
        description={bi('Stok gudang akan diperbarui otomatis sesuai status pengiriman.', 'Warehouse stock will update automatically according to shipment status.')}
      />
    </div>
  );
}
