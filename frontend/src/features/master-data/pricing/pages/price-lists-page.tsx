import { useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ListTree, Pencil, Plus, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { vmsg } from '@/lib/i18n/validation';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableToolbar, useListParams } from '@/components/data-table/data-table-toolbar';
import { PageHeader } from '@/components/layout/page-header';
import { ActiveBadge, FormField, PermissionGate } from '@/components/shared/shared';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { ApiError, apiDelete, apiList, apiPatch, apiPost } from '@/lib/api-client';
import { formatDate } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import { PriceListItemsDialog } from '../components/price-list-items-dialog';

export type PriceListItem = {
  id: string;
  code: string;
  name: string;
  validFrom: string | null;
  validTo: string | null;
  isActive: boolean;
};

const priceListSchema = z.object({
  code: z.string().trim().min(1, vmsg('Kode wajib diisi', 'Code is required')).max(30),
  name: z.string().trim().min(1, vmsg('Nama wajib diisi', 'Name is required')).max(100),
  validFrom: z.string().optional(),
  validTo: z.string().optional(),
  isActive: z.boolean(),
});

type PriceListForm = z.infer<typeof priceListSchema>;

export default function PriceListsPage(): ReactNode {
  const { t, bi } = useT();
  const lp = useListParams({ sortBy: 'code', sortOrder: 'asc' });
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PriceListItem | null>(null);
  const [itemsTarget, setItemsTarget] = useState<PriceListItem | null>(null);
  const [deleting, setDeleting] = useState<PriceListItem | null>(null);

  const isActiveFilter = lp.get('isActive');

  const listQuery = useQuery({
    queryKey: ['price-lists', 'list', lp.page, lp.limit, lp.search, lp.sortBy, lp.sortOrder, isActiveFilter],
    queryFn: ({ signal }) =>
      apiList<PriceListItem>(
        '/price-lists',
        {
          page: lp.page,
          limit: lp.limit,
          search: lp.search || undefined,
          sortBy: lp.sortBy || 'code',
          sortOrder: lp.sortOrder,
          isActive: isActiveFilter === 'true' ? true : isActiveFilter === 'false' ? false : undefined,
        },
        signal,
      ),
  });

  const form = useForm<PriceListForm>({
    resolver: zodResolver(priceListSchema),
    defaultValues: { code: '', name: '', validFrom: '', validTo: '', isActive: true },
  });

  const saveMutation = useMutation({
    mutationFn: async (v: PriceListForm) => {
      const payload = {
        code: v.code.trim().toUpperCase(),
        name: v.name.trim(),
        validFrom: v.validFrom?.trim() ? v.validFrom.trim() : null,
        validTo: v.validTo?.trim() ? v.validTo.trim() : null,
        isActive: v.isActive,
      };
      return editing
        ? apiPatch<PriceListItem>(`/price-lists/${editing.id}`, payload)
        : apiPost<PriceListItem>('/price-lists', payload);
    },
    onSuccess: () => {
      toast.success(editing ? 'Daftar harga diperbarui' : 'Daftar harga ditambahkan');
      void qc.invalidateQueries({ queryKey: ['price-lists'] });
      setModalOpen(false);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menyimpan daftar harga', 'Failed to save price list')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiDelete(`/price-lists/${id}`),
    onSuccess: () => {
      toast.success('Daftar harga dihapus');
      void qc.invalidateQueries({ queryKey: ['price-lists'] });
      setDeleting(null);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menghapus daftar harga', 'Failed to delete price list')),
  });

  const columns: ColumnDef<PriceListItem, unknown>[] = [
    { accessorKey: 'code', header: t('common.code'), meta: { sortKey: 'code' }, cell: ({ row }) => <span className="font-mono text-xs font-medium">{row.original.code}</span> },
    { accessorKey: 'name', header: bi('Nama Daftar Harga', 'Price List Name'), meta: { sortKey: 'name' } },
    {
      id: 'validity',
      header: bi('Masa Berlaku', 'Validity'),
      cell: ({ row }) =>
        row.original.validFrom || row.original.validTo
          ? `${row.original.validFrom ? formatDate(row.original.validFrom) : bi('Awal', 'Start')} – ${row.original.validTo ? formatDate(row.original.validTo) : bi('Terbuka', 'Open')}`
          : bi('Selalu berlaku', 'Always valid'),
    },
    { id: 'status', header: t('common.status'), cell: ({ row }) => <ActiveBadge active={row.original.isActive} /> },
    {
      id: 'actions',
      header: '',
      meta: { align: 'right' },
      cell: ({ row }) => (
        <div className="inline-flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setItemsTarget(row.original)}
            aria-label={`${bi('Kelola item', 'Manage items for')} ${row.original.name}`}
            title={bi('Item Harga', 'Price Items')}
            className="h-8 w-8"
          >
            <ListTree className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <PermissionGate permission="pricelists.manage">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setEditing(row.original);
                form.reset({
                  code: row.original.code,
                  name: row.original.name,
                  validFrom: row.original.validFrom ? row.original.validFrom.slice(0, 10) : '',
                  validTo: row.original.validTo ? row.original.validTo.slice(0, 10) : '',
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
              aria-label={`${bi('Hapus', 'Delete')} ${row.original.name}`}
              className="h-8 w-8 text-destructive hover:text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </PermissionGate>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('master.priceLists.title')}
        description={t('master.priceLists.desc')}
        actions={
          <PermissionGate permission="pricelists.manage">
            <Button
              onClick={() => {
                setEditing(null);
                form.reset({ code: '', name: '', validFrom: '', validTo: '', isActive: true });
                setModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('master.priceLists.add')}
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder={bi('Cari kode atau nama daftar harga...', 'Search price list code or name...')}
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label={bi('Filter status', 'Status filter')} value={isActiveFilter} onChange={(e) => lp.setParam('isActive', e.target.value)} className="w-36">
          <option value="">{t('common.allStatus')}</option>
          <option value="true">{t('common.active')}</option>
          <option value="false">{t('common.inactive')}</option>
        </Select>
      </DataTableToolbar>

      <DataTable
        columns={columns}
        data={listQuery.data?.items ?? []}
        label={t('master.priceLists.title')}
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
        title={editing ? `${bi('Edit Daftar Harga', 'Edit Price List')}: ${editing.code}` : t('master.priceLists.add')}
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit" form="pl-form" loading={saveMutation.isPending}>{t('common.save')}</Button>
          </>
        }
      >
        <form id="pl-form" onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
          <FormField id="pl-code" label={t('common.code')} required error={form.formState.errors.code?.message}>
            <Input id="pl-code" placeholder="GROSIR" {...form.register('code')} />
          </FormField>
          <FormField id="pl-name" label={t('common.name')} required error={form.formState.errors.name?.message}>
            <Input id="pl-name" placeholder={bi('Harga Grosir', 'Wholesale Price')} {...form.register('name')} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="pl-from" label={bi('Berlaku Dari (opsional)', 'Valid From (optional)')}>
              <Input id="pl-from" type="date" {...form.register('validFrom')} />
            </FormField>
            <FormField id="pl-to" label={bi('Berlaku Sampai (opsional)', 'Valid To (optional)')}>
              <Input id="pl-to" type="date" {...form.register('validTo')} />
            </FormField>
          </div>
          <label className="flex items-center gap-2 text-sm text-fg">
            <Checkbox {...form.register('isActive')} />
            {t('common.active')}
          </label>
        </form>
      </ModalDialog>

      <PriceListItemsDialog priceList={itemsTarget} onClose={() => setItemsTarget(null)} />

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && deleteMutation.mutate(deleting.id)}
        title={bi('Hapus Daftar Harga?', 'Delete Price List?')}
        description={bi(
          `Daftar harga "${deleting?.name ?? ''}" hanya dapat dihapus jika tidak dirujuk oleh customer aktif.`,
          `Price list "${deleting?.name ?? ''}" can only be deleted if not referenced by active customers.`,
        )}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
