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
import { ActiveBadge, FormField, PermissionGate } from '@/components/shared/shared';
import { TranslateInputButton, TranslatedOption, TranslatedText } from '@/components/shared/translated-text';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { ApiError, apiDelete, apiList, apiPatch, apiPost } from '@/lib/api-client';
import { useT } from '@/lib/i18n/translations';

export type CategoryItem = {
  id: string;
  code: string;
  name: string;
  parentId: string | null;
  parent?: { id: string; code: string; name: string } | null;
  isActive: boolean;
};

const categorySchema = z.object({
  code: z.string().trim().min(1, vmsg('Kode wajib diisi', 'Code is required')).max(30),
  name: z.string().trim().min(1, vmsg('Nama wajib diisi', 'Name is required')).max(100),
  parentId: z.string().optional(),
  isActive: z.boolean(),
});

type CategoryForm = z.infer<typeof categorySchema>;

export default function CategoriesPage(): ReactNode {
  const { t, bi } = useT();
  const lp = useListParams({ sortBy: 'code', sortOrder: 'asc' });
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryItem | null>(null);
  const [deleting, setDeleting] = useState<CategoryItem | null>(null);

  const isActiveFilter = lp.get('isActive');

  const listQuery = useQuery({
    queryKey: ['categories', 'list', lp.page, lp.limit, lp.search, lp.sortBy, lp.sortOrder, isActiveFilter],
    queryFn: ({ signal }) =>
      apiList<CategoryItem>(
        '/categories',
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

  const allParents = useQuery({
    queryKey: ['categories', 'options'],
    queryFn: () => apiList<CategoryItem>('/categories', { limit: 100, isActive: true }),
    staleTime: 60_000,
  });

  const form = useForm<CategoryForm>({
    resolver: zodResolver(categorySchema),
    defaultValues: { code: '', name: '', parentId: '', isActive: true },
  });

  const saveMutation = useMutation({
    mutationFn: async (values: CategoryForm) => {
      const payload = {
        code: values.code.trim().toUpperCase(),
        name: values.name.trim(),
        parentId: values.parentId ? values.parentId : null,
        isActive: values.isActive,
      };
      if (editing) return apiPatch<CategoryItem>(`/categories/${editing.id}`, payload);
      return apiPost<CategoryItem>('/categories', payload);
    },
    onSuccess: () => {
      toast.success(editing ? bi('Kategori diperbarui', 'Category updated') : bi('Kategori ditambahkan', 'Category added'));
      void qc.invalidateQueries({ queryKey: ['categories'] });
      setModalOpen(false);
      setEditing(null);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menyimpan kategori', 'Failed to save category')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiDelete(`/categories/${id}`),
    onSuccess: () => {
      toast.success(bi('Kategori dihapus', 'Category deleted'));
      void qc.invalidateQueries({ queryKey: ['categories'] });
      setDeleting(null);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menghapus kategori', 'Failed to delete category')),
  });

  const openCreate = (): void => {
    setEditing(null);
    form.reset({ code: '', name: '', parentId: '', isActive: true });
    setModalOpen(true);
  };

  const openEdit = (item: CategoryItem): void => {
    setEditing(item);
    form.reset({ code: item.code, name: item.name, parentId: item.parentId ?? '', isActive: item.isActive });
    setModalOpen(true);
  };

  const columns: ColumnDef<CategoryItem, unknown>[] = [
    { accessorKey: 'code', header: t('common.code'), meta: { sortKey: 'code' }, cell: ({ row }) => <span className="font-mono text-xs font-medium">{row.original.code}</span> },
    {
      accessorKey: 'name',
      header: t('common.name'),
      meta: { sortKey: 'name' },
      cell: ({ row }) => <TranslatedText text={row.original.name} />,
    },
    {
      id: 'parent',
      header: 'Parent',
      cell: ({ row }) => (
        <span className="text-fg-muted">
          {row.original.parent?.name ? <TranslatedText text={row.original.parent.name} /> : '-'}
        </span>
      ),
    },
    { id: 'status', header: t('common.status'), cell: ({ row }) => <ActiveBadge active={row.original.isActive} /> },
    {
      id: 'actions',
      header: '',
      meta: { align: 'right' },
      cell: ({ row }) => (
        <PermissionGate permission="master.manage">
          <div className="inline-flex items-center gap-1">
            <Button variant="ghost" size="icon" onClick={() => openEdit(row.original)} aria-label={`Edit ${row.original.name}`} className="h-8 w-8">
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="icon" onClick={() => setDeleting(row.original)} aria-label={`${bi('Hapus', 'Delete')} ${row.original.name}`} className="h-8 w-8 text-destructive hover:text-destructive">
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
        title={t('master.categories.title')}
        description={t('master.categories.desc')}
        actions={
          <PermissionGate permission="master.manage">
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('master.categories.add')}
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder={t('common.search')}
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select
          aria-label={bi('Filter status', 'Status filter')}
          value={isActiveFilter}
          onChange={(e) => lp.setParam('isActive', e.target.value)}
          className="w-36"
        >
          <option value="">{t('common.allStatus')}</option>
          <option value="true">{t('common.active')}</option>
          <option value="false">{t('common.inactive')}</option>
        </Select>
      </DataTableToolbar>

      <DataTable
        columns={columns}
        data={listQuery.data?.items ?? []}
        label={bi('Daftar Kategori', 'Categories list')}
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
        emptyTitle={bi('Belum ada kategori', 'No categories yet')}
        emptyDescription={bi('Tambahkan kategori pertama untuk mengelompokkan produk.', 'Add your first category to group products.')}
      />

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? bi('Edit Kategori', 'Edit Category') : t('master.categories.add')}
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="category-form" loading={saveMutation.isPending}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <form id="category-form" onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
          <FormField
            id="cat-code"
            label={t('common.code')}
            required
            error={form.formState.errors.code?.message}
            hint={bi('Huruf besar, angka, titik, strip, atau garis bawah.', 'Uppercase letters, numbers, dot, dash, or underscore.')}
          >
            <Input id="cat-code" placeholder="ELEKTRONIK" {...form.register('code')} />
          </FormField>
          <FormField id="cat-name" label={t('common.name')} required error={form.formState.errors.name?.message}>
            <div className="flex items-center gap-2">
              <Input id="cat-name" placeholder={bi('Elektronik', 'Electronics')} {...form.register('name')} />
              <TranslateInputButton
                value={form.watch('name')}
                onTranslated={(val) => form.setValue('name', val, { shouldDirty: true })}
              />
            </div>
          </FormField>
          <FormField id="cat-parent" label={bi('Kategori Induk', 'Parent Category')}>
            <Select id="cat-parent" {...form.register('parentId')}>
              <option value="">{bi('— Tanpa Induk —', '— No Parent —')}</option>
              {(allParents.data?.items ?? [])
                .filter((p) => p.id !== editing?.id)
                .map((p) => (
                  <TranslatedOption key={p.id} value={p.id} prefix={`${p.code} — `} text={p.name} />
                ))}
            </Select>
          </FormField>
          <label className="flex items-center gap-2 text-sm text-fg">
            <Checkbox {...form.register('isActive')} />
            {t('common.active')}
          </label>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && deleteMutation.mutate(deleting.id)}
        title={bi('Hapus Kategori?', 'Delete Category?')}
        description={bi(
          bi(`Kategori "${deleting?.name ?? ''}" akan dinonaktifkan dari daftar aktif.`, `Category "${deleting?.name ?? ''}" will be deactivated from the active list.`),
          `Category "${deleting?.name ?? ''}" will be deactivated from active list.`,
        )}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
