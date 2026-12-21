import { useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableToolbar, useListParams } from '@/components/data-table/data-table-toolbar';
import { PageHeader } from '@/components/layout/page-header';
import { ActiveBadge, FormField, PermissionGate } from '@/components/shared/shared';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { Badge } from '@/components/ui/primitives';
import { ApiError, apiDelete, apiList, apiPatch, apiPost } from '@/lib/api-client';
import { useT } from '@/lib/i18n/translations';

export type WarehouseItem = {
  id: string;
  code: string;
  name: string;
  type: 'NORMAL' | 'DAMAGED';
  address: string | null;
  isActive: boolean;
};

const warehouseSchema = z.object({
  code: z.string().trim().min(1, 'Kode wajib diisi').max(30),
  name: z.string().trim().min(1, 'Nama wajib diisi').max(100),
  type: z.enum(['NORMAL', 'DAMAGED']),
  address: z.string().max(500).optional(),
  isActive: z.boolean(),
});

type WarehouseForm = z.infer<typeof warehouseSchema>;

export default function WarehousesPage(): ReactNode {
  const { t } = useT();
  const lp = useListParams({ sortBy: 'code', sortOrder: 'asc' });
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<WarehouseItem | null>(null);
  const [deleting, setDeleting] = useState<WarehouseItem | null>(null);

  const typeFilter = lp.get('type');
  const isActiveFilter = lp.get('isActive');

  const listQuery = useQuery({
    queryKey: ['warehouses', 'list', lp.page, lp.limit, lp.search, lp.sortBy, lp.sortOrder, typeFilter, isActiveFilter],
    queryFn: ({ signal }) =>
      apiList<WarehouseItem>(
        '/warehouses',
        {
          page: lp.page,
          limit: lp.limit,
          search: lp.search || undefined,
          sortBy: lp.sortBy || 'code',
          sortOrder: lp.sortOrder,
          type: typeFilter || undefined,
          isActive: isActiveFilter === 'true' ? true : isActiveFilter === 'false' ? false : undefined,
        },
        signal,
      ),
  });

  const form = useForm<WarehouseForm>({
    resolver: zodResolver(warehouseSchema),
    defaultValues: { code: '', name: '', type: 'NORMAL', address: '', isActive: true },
  });

  const saveMutation = useMutation({
    mutationFn: async (values: WarehouseForm) => {
      const payload = {
        code: values.code.trim().toUpperCase(),
        name: values.name.trim(),
        type: values.type,
        address: values.address?.trim() || undefined,
        isActive: values.isActive,
      };
      return editing
        ? apiPatch<WarehouseItem>(`/warehouses/${editing.id}`, payload)
        : apiPost<WarehouseItem>('/warehouses', payload);
    },
    onSuccess: () => {
      toast.success(editing ? 'Gudang diperbarui' : 'Gudang ditambahkan');
      void qc.invalidateQueries({ queryKey: ['warehouses'] });
      setModalOpen(false);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal menyimpan gudang'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiDelete(`/warehouses/${id}`),
    onSuccess: () => {
      toast.success('Gudang dihapus');
      void qc.invalidateQueries({ queryKey: ['warehouses'] });
      setDeleting(null);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal menghapus gudang'),
  });

  const columns: ColumnDef<WarehouseItem, unknown>[] = [
    { accessorKey: 'code', header: 'Kode', meta: { sortKey: 'code' }, cell: ({ row }) => <span className="font-mono text-xs font-medium">{row.original.code}</span> },
    { accessorKey: 'name', header: 'Nama Gudang', meta: { sortKey: 'name' } },
    {
      id: 'type',
      header: 'Tipe',
      cell: ({ row }) => (
        <Badge variant={row.original.type === 'NORMAL' ? 'info' : 'warning'}>
          {row.original.type === 'NORMAL' ? 'Normal' : 'Barang Rusak'}
        </Badge>
      ),
    },
    { id: 'address', header: 'Alamat', cell: ({ row }) => <span className="text-fg-muted">{row.original.address ?? '-'}</span> },
    { id: 'status', header: 'Status', cell: ({ row }) => <ActiveBadge active={row.original.isActive} /> },
    {
      id: 'actions',
      header: '',
      meta: { align: 'right' },
      cell: ({ row }) => (
        <PermissionGate permission="master.manage">
          <div className="inline-flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setEditing(row.original);
                form.reset({
                  code: row.original.code,
                  name: row.original.name,
                  type: row.original.type,
                  address: row.original.address ?? '',
                  isActive: row.original.isActive,
                });
                setModalOpen(true);
              }}
              aria-label={`Edit ${row.original.name}`}
              className="h-8 w-8"
            >
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setDeleting(row.original)}
              aria-label={`Hapus ${row.original.name}`}
              className="h-8 w-8 text-destructive hover:text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        </PermissionGate>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('master.warehouses.title')}
        description={t('master.warehouses.desc')}
        actions={
          <PermissionGate permission="master.manage">
            <Button
              onClick={() => {
                setEditing(null);
                form.reset({ code: '', name: '', type: 'NORMAL', address: '', isActive: true });
                setModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('master.warehouses.add')}
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder="Cari kode atau nama gudang..."
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label="Filter tipe" value={typeFilter} onChange={(e) => lp.setParam('type', e.target.value)} className="w-40">
          <option value="">Semua Tipe</option>
          <option value="NORMAL">Normal</option>
          <option value="DAMAGED">Barang Rusak</option>
        </Select>
        <Select aria-label="Filter status" value={isActiveFilter} onChange={(e) => lp.setParam('isActive', e.target.value)} className="w-36">
          <option value="">Semua Status</option>
          <option value="true">Aktif</option>
          <option value="false">Nonaktif</option>
        </Select>
      </DataTableToolbar>

      <DataTable
        columns={columns}
        data={listQuery.data?.items ?? []}
        label="Daftar Gudang"
        isLoading={listQuery.isLoading}
        error={listQuery.error}
        onRetry={() => void listQuery.refetch()}
        meta={listQuery.data?.meta}
        onPageChange={lp.setPage}
        sortBy={lp.sortBy}
        sortOrder={lp.sortOrder}
        onSortChange={lp.toggleSort}
        hasActiveFilter={lp.hasActiveFilter}
        onResetFilter={lp.resetAll}
      />

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Gudang' : 'Tambah Gudang'}
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              Batal
            </Button>
            <Button type="submit" form="warehouse-form" loading={saveMutation.isPending}>
              Simpan
            </Button>
          </>
        }
      >
        <form id="warehouse-form" onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="wh-code" label="Kode" required error={form.formState.errors.code?.message}>
              <Input id="wh-code" placeholder="GDG-UTAMA" {...form.register('code')} />
            </FormField>
            <FormField id="wh-type" label="Tipe Gudang" required>
              <Select id="wh-type" {...form.register('type')}>
                <option value="NORMAL">Normal</option>
                <option value="DAMAGED">Barang Rusak</option>
              </Select>
            </FormField>
          </div>
          <FormField id="wh-name" label="Nama Gudang" required error={form.formState.errors.name?.message}>
            <Input id="wh-name" placeholder="Gudang Utama Jakarta" {...form.register('name')} />
          </FormField>
          <FormField id="wh-address" label="Alamat">
            <Textarea id="wh-address" placeholder="Alamat lengkap gudang..." {...form.register('address')} />
          </FormField>
          <label className="flex items-center gap-2 text-sm text-fg">
            <Checkbox {...form.register('isActive')} />
            Aktif
          </label>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && deleteMutation.mutate(deleting.id)}
        title="Hapus Gudang?"
        description={`Gudang "${deleting?.name ?? ''}" hanya dapat dihapus jika tidak memiliki saldo stok.`}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
