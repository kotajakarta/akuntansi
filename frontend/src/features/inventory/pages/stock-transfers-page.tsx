import { useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Eye, PackageCheck, Plus, Trash2, Truck, X } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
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
  productId: z.string().min(1, 'Produk wajib dipilih'),
  uomId: z.string().min(1, 'Satuan wajib dipilih'),
  qty: z.string().regex(/^\d{1,14}(\.\d{1,4})?$/, 'Qty harus > 0'),
});

const transferSchema = z
  .object({
    fromWarehouseId: z.string().min(1, 'Gudang asal wajib dipilih'),
    toWarehouseId: z.string().min(1, 'Gudang tujuan wajib dipilih'),
    date: z.string().min(10, 'Tanggal wajib diisi'),
    notes: z.string().max(1000).optional(),
    lines: z.array(transferLineSchema).min(1, 'Minimal 1 baris produk'),
  })
  .refine((v) => v.fromWarehouseId !== v.toWarehouseId, {
    message: 'Gudang tujuan harus berbeda dengan gudang asal',
    path: ['toWarehouseId'],
  });

type TransferForm = z.infer<typeof transferSchema>;

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function StockTransfersPage(): ReactNode {
  const { t } = useT();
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
      toast.success('Dokumen transfer gudang berhasil dibuat');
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
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal membuat transfer gudang'),
  });

  const actionMutation = useMutation({
    mutationFn: async ({ doc, action }: { doc: StockTransferItem; action: 'ship' | 'receive' | 'cancel' | 'delete' }) => {
      if (action === 'delete') return apiDelete(`/stock-transfers/${doc.id}`);
      return apiPost(`/stock-transfers/${doc.id}/${action}`);
    },
    onSuccess: (_data, vars) => {
      const label = { ship: 'dikirim', receive: 'diterima', cancel: 'dibatalkan', delete: 'dihapus' }[vars.action];
      toast.success(`Transfer ${vars.doc.number} berhasil ${label}`);
      setConfirmAction(null);
      setViewing(null);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal memproses transfer'),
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
      header: 'Nomor',
      cell: ({ row }) => <span className="font-mono text-xs font-semibold">{row.original.number}</span>,
    },
    {
      accessorKey: 'date',
      header: 'Tanggal',
      cell: ({ row }) => formatDate(row.original.date),
    },
    {
      id: 'route',
      header: 'Asal → Tujuan',
      cell: ({ row }) => (
        <span className="text-sm">
          {row.original.fromWarehouse.code} → {row.original.toWarehouse.code}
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
              <PermissionGate permission="inventory.transfer">
                <Button size="icon" variant="ghost" title="Kirim" onClick={() => setConfirmAction({ doc, action: 'ship' })}>
                  <Truck className="h-4 w-4 text-primary" />
                </Button>
                <Button size="icon" variant="ghost" title="Hapus" onClick={() => setConfirmAction({ doc, action: 'delete' })}>
                  <Trash2 className="h-4 w-4 text-danger" />
                </Button>
              </PermissionGate>
            )}
            {doc.status === 'IN_TRANSIT' && (
              <PermissionGate permission="inventory.transfer">
                <Button size="icon" variant="ghost" title="Terima di Tujuan" onClick={() => setConfirmAction({ doc, action: 'receive' })}>
                  <PackageCheck className="h-4 w-4 text-emerald-600" />
                </Button>
              </PermissionGate>
            )}
            {(doc.status === 'DRAFT' || doc.status === 'IN_TRANSIT') && (
              <PermissionGate permission="inventory.transfer">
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
        searchPlaceholder="Cari nomor transfer..."
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label="Filter status" className="w-44" value={statusFilter} onChange={(e) => lp.setParam('status', e.target.value)}>
          <option value="">Semua Status</option>
          <option value="DRAFT">Draft</option>
          <option value="IN_TRANSIT">Dalam Pengiriman</option>
          <option value="RECEIVED">Diterima</option>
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
        label="Tabel Transfer Gudang"
        columns={columns}
        data={listQuery.data?.items ?? []}
        meta={listQuery.data?.meta}
        isLoading={listQuery.isLoading}
        onPageChange={lp.setPage}
        hasActiveFilter={lp.hasActiveFilter}
        onResetFilter={lp.resetAll}
        emptyTitle="Belum ada transfer gudang"
        emptyDescription="Buat transfer baru untuk memindahkan stok dari satu gudang ke gudang lainnya."
      />

      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title="Buat Transfer Gudang" size="lg">
        <form onSubmit={form.handleSubmit((v) => createMutation.mutate(v))} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField id="trf-from" label="Gudang Asal" required error={form.formState.errors.fromWarehouseId?.message}>
              <Select id="trf-from" {...form.register('fromWarehouseId')}>
                <option value="">— Pilih Asal —</option>
                {(warehousesQuery.data?.items ?? []).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="trf-to" label="Gudang Tujuan" required error={form.formState.errors.toWarehouseId?.message}>
              <Select id="trf-to" {...form.register('toWarehouseId')}>
                <option value="">— Pilih Tujuan —</option>
                {(warehousesQuery.data?.items ?? []).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="trf-date" label="Tanggal" required error={form.formState.errors.date?.message}>
              <Input id="trf-date" type="date" {...form.register('date')} />
            </FormField>
          </div>
          <FormField id="trf-notes" label="Catatan" error={form.formState.errors.notes?.message}>
            <Textarea id="trf-notes" rows={2} {...form.register('notes')} />
          </FormField>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-text-primary">Baris Produk</span>
              <Button type="button" size="sm" variant="secondary" onClick={() => append({ productId: '', uomId: '', qty: '1' })}>
                <Plus className="h-3.5 w-3.5" />
                Tambah Baris
              </Button>
            </div>
            {fields.map((field, idx) => (
              <div key={field.id} className="grid grid-cols-12 gap-2 rounded-lg border border-border p-2.5">
                <div className="col-span-6">
                  <Select
                    aria-label="Produk"
                    value={form.watch(`lines.${idx}.productId`)}
                    onChange={(e) => handleProductChange(idx, e.target.value)}
                  >
                    <option value="">— Pilih Produk —</option>
                    {(productsQuery.data?.items ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.sku} — {p.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="col-span-3">
                  <Select aria-label="Satuan" {...form.register(`lines.${idx}.uomId`)}>
                    <option value="">— Satuan —</option>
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
                    <Trash2 className="h-4 w-4 text-danger" />
                  </Button>
                </div>
              </div>
            ))}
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

      <ModalDialog open={Boolean(viewing)} onClose={() => setViewing(null)} title={viewing ? `Detail ${viewing.number}` : ''} size="lg">
        {viewing && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-surface-muted p-3">
              <div>
                <p className="text-xs text-text-muted">Gudang Asal → Tujuan</p>
                <p className="font-medium">
                  {viewing.fromWarehouse.code} ({viewing.fromWarehouse.name}) → {viewing.toWarehouse.code} ({viewing.toWarehouse.name})
                </p>
              </div>
              <div>
                <p className="text-xs text-text-muted">Tanggal & Status</p>
                <div className="flex items-center gap-2">
                  <span>{formatDate(viewing.date)}</span>
                  <DocStatusBadge status={viewing.status} />
                </div>
              </div>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-text-muted">
                  <th className="py-2">Produk</th>
                  <th className="py-2">Satuan</th>
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">Qty Dasar</th>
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
        confirmLabel={confirmAction ? { ship: 'Kirim', receive: 'Terima', cancel: 'Batalkan', delete: 'Hapus' }[confirmAction.action] : 'Ya'}
        title={
          confirmAction
            ? `${{ ship: 'Kirim', receive: 'Terima', cancel: 'Batalkan', delete: 'Hapus' }[confirmAction.action]} ${confirmAction.doc.number}?`
            : ''
        }
        description="Stok gudang akan diperbarui otomatis sesuai status pengiriman."
      />
    </div>
  );
}
