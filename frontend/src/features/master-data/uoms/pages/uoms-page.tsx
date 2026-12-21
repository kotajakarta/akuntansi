import { useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { vmsg } from '@/lib/i18n/validation';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableToolbar, useListParams } from '@/components/data-table/data-table-toolbar';
import { PageHeader } from '@/components/layout/page-header';
import { FormField, PermissionGate } from '@/components/shared/shared';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { ApiError, apiDelete, apiList, apiPatch, apiPost } from '@/lib/api-client';
import { useT } from '@/lib/i18n/translations';

export type UomItem = { id: string; code: string; name: string };

const uomSchema = z.object({
  code: z.string().trim().min(1, vmsg('Kode wajib diisi', 'Code is required')).max(10, vmsg('Maksimal 10 karakter', 'At most 10 characters')),
  name: z.string().trim().min(1, vmsg('Nama wajib diisi', 'Name is required')).max(50, vmsg('Maksimal 50 karakter', 'At most 50 characters')),
});

type UomForm = z.infer<typeof uomSchema>;

export default function UomsPage(): ReactNode {
  const { t, bi } = useT();
  const lp = useListParams({ sortBy: 'code', sortOrder: 'asc' });
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UomItem | null>(null);
  const [deleting, setDeleting] = useState<UomItem | null>(null);

  const listQuery = useQuery({
    queryKey: ['uoms', 'list', lp.page, lp.limit, lp.search, lp.sortBy, lp.sortOrder],
    queryFn: ({ signal }) =>
      apiList<UomItem>(
        '/uoms',
        { page: lp.page, limit: lp.limit, search: lp.search || undefined, sortBy: lp.sortBy || 'code', sortOrder: lp.sortOrder },
        signal,
      ),
  });

  const form = useForm<UomForm>({ resolver: zodResolver(uomSchema), defaultValues: { code: '', name: '' } });

  const saveMutation = useMutation({
    mutationFn: async (values: UomForm) => {
      const payload = { code: values.code.trim().toUpperCase(), name: values.name.trim() };
      return editing ? apiPatch<UomItem>(`/uoms/${editing.id}`, payload) : apiPost<UomItem>('/uoms', payload);
    },
    onSuccess: () => {
      toast.success(editing ? bi('Satuan diperbarui', 'Unit updated') : bi('Satuan ditambahkan', 'Unit added'));
      void qc.invalidateQueries({ queryKey: ['uoms'] });
      setModalOpen(false);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menyimpan satuan', 'Failed to save unit')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiDelete(`/uoms/${id}`),
    onSuccess: () => {
      toast.success(bi('Satuan dihapus', 'Unit deleted'));
      void qc.invalidateQueries({ queryKey: ['uoms'] });
      setDeleting(null);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menghapus satuan', 'Failed to delete unit')),
  });

  const columns: ColumnDef<UomItem, unknown>[] = [
    { accessorKey: 'code', header: 'Kode', meta: { sortKey: 'code' }, cell: ({ row }) => <span className="font-mono text-xs font-medium">{row.original.code}</span> },
    { accessorKey: 'name', header: bi('Nama Satuan', 'Unit Name'), meta: { sortKey: 'name' } },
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
                form.reset({ code: row.original.code, name: row.original.name });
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
              aria-label={`${bi('Hapus', 'Delete')} ${row.original.name}`}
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
        title={t('master.uoms.title')}
        description={t('master.uoms.desc')}
        actions={
          <PermissionGate permission="master.manage">
            <Button
              onClick={() => {
                setEditing(null);
                form.reset({ code: '', name: '' });
                setModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('master.uoms.add')}
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder={bi('Cari kode atau nama satuan...', 'Search unit code or name...')}
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      />

      <DataTable
        columns={columns}
        data={listQuery.data?.items ?? []}
        label={t('master.uoms.title')}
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
        title={editing ? bi('Edit Satuan', 'Edit Unit') : t('master.uoms.add')}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="uom-form" loading={saveMutation.isPending}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <form id="uom-form" onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
          <FormField
            id="uom-code"
            label={t('common.code')}
            required
            error={form.formState.errors.code?.message}
            hint={bi('Huruf besar dan angka, maks 10 karakter.', 'Uppercase letters and digits, max 10 characters.')}
          >
            <Input id="uom-code" placeholder="PCS" {...form.register('code')} />
          </FormField>
          <FormField id="uom-name" label={bi('Nama Satuan', 'Unit Name')} required error={form.formState.errors.name?.message}>
            <Input id="uom-name" placeholder="Pieces" {...form.register('name')} />
          </FormField>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && deleteMutation.mutate(deleting.id)}
        title={bi('Hapus Satuan?', 'Delete Unit?')}
        description={bi(
          bi(`Satuan "${deleting?.code ?? ''}" akan dihapus jika tidak dipakai oleh produk aktif.`, `Unit "${deleting?.code ?? ''}" will be deleted if not used by active products.`),
          `Unit "${deleting?.code ?? ''}" will be deleted if unused by active products.`,
        )}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
