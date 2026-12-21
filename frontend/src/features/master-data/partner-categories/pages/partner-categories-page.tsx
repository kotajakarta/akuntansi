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
import { TranslatedText } from '@/components/shared/translated-text';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { ApiError, apiDelete, apiList, apiPatch, apiPost } from '@/lib/api-client';
import { useT } from '@/lib/i18n/translations';
import { cn } from '@/lib/utils';

export type PartnerType = 'CUSTOMER' | 'SUPPLIER';

export type PartnerCategoryItem = {
  id: string;
  type: PartnerType;
  code: string;
  name: string;
  description: string | null;
  isActive: boolean;
};

const PARTNER_TYPES: readonly PartnerType[] = ['CUSTOMER', 'SUPPLIER'];

const schema = z.object({
  type: z.enum(['CUSTOMER', 'SUPPLIER']),
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._-]{1,30}$/, vmsg('Huruf, angka, titik, strip, atau garis bawah (maks 30)', 'Letters, numbers, dot, dash, or underscore (max 30)')),
  name: z.string().trim().min(1, vmsg('Nama wajib diisi', 'Name is required')).max(100),
  description: z.string().max(500),
  isActive: z.boolean(),
});

type FormValues = z.infer<typeof schema>;

export default function PartnerCategoriesPage(): ReactNode {
  const { t, bi } = useT();
  const lp = useListParams({ sortBy: 'code', sortOrder: 'asc' });
  const qc = useQueryClient();
  const [type, setType] = useState<PartnerType>('CUSTOMER');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<PartnerCategoryItem | null>(null);
  const [deleting, setDeleting] = useState<PartnerCategoryItem | null>(null);

  const isActiveFilter = lp.get('isActive');
  const typeLabel = (value: PartnerType): string => (value === 'CUSTOMER' ? 'Customer' : 'Supplier');

  const listQuery = useQuery({
    queryKey: ['partner-categories', 'list', type, lp.page, lp.limit, lp.search, lp.sortBy, lp.sortOrder, isActiveFilter],
    queryFn: ({ signal }) =>
      apiList<PartnerCategoryItem>(
        '/partner-categories',
        {
          type,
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

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { type, code: '', name: '', description: '', isActive: true },
  });

  const saveMutation = useMutation({
    mutationFn: async (values: FormValues) => {
      const base = {
        code: values.code.trim().toUpperCase(),
        name: values.name.trim(),
        description: values.description.trim() || undefined,
        isActive: values.isActive,
      };
      if (editing) return apiPatch<PartnerCategoryItem>(`/partner-categories/${editing.id}`, base);
      return apiPost<PartnerCategoryItem>('/partner-categories', { ...base, type: values.type });
    },
    onSuccess: () => {
      toast.success(editing ? bi('Kategori partner diperbarui', 'Partner category updated') : bi('Kategori partner ditambahkan', 'Partner category added'));
      void qc.invalidateQueries({ queryKey: ['partner-categories'] });
      setModalOpen(false);
      setEditing(null);
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : bi('Gagal menyimpan kategori partner', 'Failed to save partner category')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiDelete(`/partner-categories/${id}`),
    onSuccess: () => {
      toast.success(bi('Kategori partner dihapus', 'Partner category deleted'));
      void qc.invalidateQueries({ queryKey: ['partner-categories'] });
      setDeleting(null);
    },
    onError: (err) =>
      toast.error(err instanceof ApiError ? err.message : bi('Gagal menghapus kategori partner', 'Failed to delete partner category')),
  });

  const switchType = (next: PartnerType): void => {
    setType(next);
    lp.setPage(1);
  };

  const openCreate = (): void => {
    setEditing(null);
    form.reset({ type, code: '', name: '', description: '', isActive: true });
    setModalOpen(true);
  };

  const openEdit = (item: PartnerCategoryItem): void => {
    setEditing(item);
    form.reset({ type: item.type, code: item.code, name: item.name, description: item.description ?? '', isActive: item.isActive });
    setModalOpen(true);
  };

  const columns: ColumnDef<PartnerCategoryItem, unknown>[] = [
    {
      accessorKey: 'code',
      header: t('common.code'),
      meta: { sortKey: 'code' },
      cell: ({ row }) => <span className="font-mono text-xs font-medium">{row.original.code}</span>,
    },
    { accessorKey: 'name', header: t('common.name'), meta: { sortKey: 'name' }, cell: ({ row }) => <TranslatedText text={row.original.name} /> },
    {
      id: 'description',
      header: bi('Deskripsi', 'Description'),
      cell: ({ row }) => (
        <span className="text-fg-muted">{row.original.description ? <TranslatedText text={row.original.description} /> : '-'}</span>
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
        title={t('master.partnerCategories.title')}
        description={t('master.partnerCategories.desc')}
        actions={
          <PermissionGate permission="master.manage">
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('master.partnerCategories.add')}
            </Button>
          </PermissionGate>
        }
      />

      <div role="tablist" aria-label={bi('Tipe partner', 'Partner type')} className="inline-flex rounded-lg border border-border bg-surface-subtle p-1">
        {PARTNER_TYPES.map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={type === value}
            onClick={() => switchType(value)}
            className={cn(
              'rounded-md px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer',
              type === value ? 'bg-surface text-fg shadow-sm' : 'text-fg-muted hover:text-fg',
            )}
          >
            {typeLabel(value)}
          </button>
        ))}
      </div>

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder={t('common.search')}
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
        label={bi('Daftar Kategori Partner', 'Partner categories list')}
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
        emptyDescription={bi(
          `Tambahkan kategori untuk mengelompokkan ${typeLabel(type).toLowerCase()}.`,
          `Add a category to group ${typeLabel(type).toLowerCase()}s.`,
        )}
      />

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? bi('Edit Kategori Partner', 'Edit Partner Category') : t('master.partnerCategories.add')}
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="partner-category-form" loading={saveMutation.isPending}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <form id="partner-category-form" onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
          <FormField
            id="pc-type"
            label={bi('Tipe', 'Type')}
            required
            hint={editing ? bi('Tipe tidak bisa diubah setelah dibuat.', 'Type cannot be changed after creation.') : undefined}
          >
            {editing ? (
              <Input id="pc-type" value={typeLabel(editing.type)} readOnly disabled />
            ) : (
              <Select id="pc-type" {...form.register('type')}>
                {PARTNER_TYPES.map((value) => (
                  <option key={value} value={value}>
                    {typeLabel(value)}
                  </option>
                ))}
              </Select>
            )}
          </FormField>
          <FormField
            id="pc-code"
            label={t('common.code')}
            required
            error={form.formState.errors.code?.message}
            hint={bi('Huruf besar, angka, titik, strip, atau garis bawah.', 'Uppercase letters, numbers, dot, dash, or underscore.')}
          >
            <Input id="pc-code" placeholder="RETAIL" {...form.register('code')} />
          </FormField>
          <FormField id="pc-name" label={t('common.name')} required error={form.formState.errors.name?.message}>
            <Input id="pc-name" placeholder={bi('Toko Retail', 'Retail Store')} {...form.register('name')} />
          </FormField>
          <FormField id="pc-desc" label={bi('Deskripsi', 'Description')} error={form.formState.errors.description?.message}>
            <Textarea id="pc-desc" rows={3} {...form.register('description')} />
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
        title={bi('Hapus Kategori Partner?', 'Delete Partner Category?')}
        description={bi(
          `Kategori "${deleting?.name ?? ''}" akan dihapus dari daftar aktif. Kategori yang masih dipakai customer/supplier tidak bisa dihapus.`,
          `Category "${deleting?.name ?? ''}" will be removed from the active list. Categories still used by customers/suppliers cannot be deleted.`,
        )}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
