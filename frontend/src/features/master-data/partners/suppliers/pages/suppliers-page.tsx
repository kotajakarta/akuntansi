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
import { TranslatedText } from '@/components/shared/translated-text';
import { buildPartnerPayload, partnerBaseSchema, TAX_ID_TYPE_LABELS, TAX_ID_TYPES, type TaxIdType } from '../../tax-identity.schema';
import { PartnerCategoryFilter, PartnerCategorySelect } from '../../partner-category-field';

export type SupplierItem = {
  id: string;
  code: string;
  name: string;
  address: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  contactPerson: string | null;
  taxIdType: TaxIdType | null;
  taxIdNumber: string | null;
  nitku: string | null;
  isPkp: boolean;
  partnerCategoryId: string | null;
  partnerCategory?: { id: string; code: string; name: string } | null;
  paymentTermDays: number;
  isActive: boolean;
};

const supplierSchema = partnerBaseSchema.and(
  z.object({ paymentTermDays: z.coerce.number().int().min(0).max(365) }),
);

type SupplierForm = z.infer<typeof supplierSchema>;

export default function SuppliersPage(): ReactNode {
  const { t, bi } = useT();
  const lp = useListParams({ sortBy: 'code', sortOrder: 'asc' });
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SupplierItem | null>(null);
  const [deleting, setDeleting] = useState<SupplierItem | null>(null);

  const isActiveFilter = lp.get('isActive');
  const categoryFilter = lp.get('partnerCategoryId');

  const listQuery = useQuery({
    queryKey: ['suppliers', 'list', lp.page, lp.limit, lp.search, lp.sortBy, lp.sortOrder, isActiveFilter, categoryFilter],
    queryFn: ({ signal }) =>
      apiList<SupplierItem>(
        '/suppliers',
        {
          page: lp.page,
          limit: lp.limit,
          search: lp.search || undefined,
          sortBy: lp.sortBy || 'code',
          sortOrder: lp.sortOrder,
          isActive: isActiveFilter === 'true' ? true : isActiveFilter === 'false' ? false : undefined,
          partnerCategoryId: categoryFilter || undefined,
        },
        signal,
      ),
  });

  const form = useForm<SupplierForm>({
    resolver: zodResolver(supplierSchema) as never,
    defaultValues: {
      code: '',
      name: '',
      address: '',
      city: '',
      phone: '',
      email: '',
      contactPerson: '',
      taxIdType: '',
      taxIdNumber: '',
      nitku: '',
      partnerCategoryId: '',
      isPkp: false,
      isActive: true,
      paymentTermDays: 30,
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (v: SupplierForm) => {
      const payload = { ...buildPartnerPayload(v), paymentTermDays: v.paymentTermDays };
      return editing
        ? apiPatch<SupplierItem>(`/suppliers/${editing.id}`, payload)
        : apiPost<SupplierItem>('/suppliers', payload);
    },
    onSuccess: () => {
      toast.success(editing ? bi('Supplier diperbarui', 'Supplier updated') : bi('Supplier ditambahkan', 'Supplier added'));
      void qc.invalidateQueries({ queryKey: ['suppliers'] });
      setModalOpen(false);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menyimpan supplier', 'Failed to save supplier')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiDelete(`/suppliers/${id}`),
    onSuccess: () => {
      toast.success(bi('Supplier dihapus', 'Supplier deleted'));
      void qc.invalidateQueries({ queryKey: ['suppliers'] });
      setDeleting(null);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menghapus supplier', 'Failed to delete supplier')),
  });

  const columns: ColumnDef<SupplierItem, unknown>[] = [
    { accessorKey: 'code', header: t('common.code'), meta: { sortKey: 'code' }, cell: ({ row }) => <span className="font-mono text-xs font-medium">{row.original.code}</span> },
    {
      accessorKey: 'name',
      header: bi('Nama Supplier', 'Supplier Name'),
      meta: { sortKey: 'name' },
      cell: ({ row }) => (
        <div>
          <p className="font-medium text-fg">{row.original.name}</p>
          <p className="text-xs text-fg-muted">{[row.original.city, row.original.phone].filter(Boolean).join(' · ') || '-'}</p>
        </div>
      ),
    },
    {
      id: 'category',
      header: bi('Kategori', 'Category'),
      cell: ({ row }) => (
        <span className="text-fg-muted">{row.original.partnerCategory ? <TranslatedText text={row.original.partnerCategory.name} /> : '-'}</span>
      ),
    },
    {
      id: 'tax',
      header: bi('Pajak / NPWP', 'Tax / NPWP'),
      cell: ({ row }) => (
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-1.5">
            <Badge variant={row.original.isPkp ? 'success' : 'neutral'}>{row.original.isPkp ? 'PKP' : 'Non-PKP'}</Badge>
          </div>
          {row.original.taxIdNumber ? (
            <span className="font-mono text-[11px] text-fg-muted">
              {row.original.taxIdType ? `${bi(...TAX_ID_TYPE_LABELS[row.original.taxIdType])}: ` : ''}{row.original.taxIdNumber}
            </span>
          ) : null}
        </div>
      ),
    },
    { id: 'term', header: bi('Termin', 'Terms'), meta: { align: 'right' }, cell: ({ row }) => `${row.original.paymentTermDays} ${t('common.days')}` },
    { id: 'status', header: t('common.status'), cell: ({ row }) => <ActiveBadge active={row.original.isActive} /> },
    {
      id: 'actions',
      header: '',
      meta: { align: 'right' },
      cell: ({ row }) => (
        <PermissionGate permission="suppliers.manage">
          <div className="inline-flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setEditing(row.original);
                form.reset({
                  code: row.original.code,
                  name: row.original.name,
                  address: row.original.address ?? '',
                  city: row.original.city ?? '',
                  phone: row.original.phone ?? '',
                  email: row.original.email ?? '',
                  contactPerson: row.original.contactPerson ?? '',
                  taxIdType: row.original.taxIdType ?? '',
                  taxIdNumber: row.original.taxIdNumber ?? '',
                  nitku: row.original.nitku ?? '',
                  partnerCategoryId: row.original.partnerCategoryId ?? '',
                  isPkp: row.original.isPkp,
                  isActive: row.original.isActive,
                  paymentTermDays: row.original.paymentTermDays,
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
          </div>
        </PermissionGate>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('master.suppliers.title')}
        description={t('master.suppliers.desc')}
        actions={
          <PermissionGate permission="suppliers.manage">
            <Button
              onClick={() => {
                setEditing(null);
                form.reset({
                  code: '',
                  name: '',
                  address: '',
                  city: '',
                  phone: '',
                  email: '',
                  contactPerson: '',
                  taxIdType: '',
                  taxIdNumber: '',
                  nitku: '',
                  partnerCategoryId: '',
                  isPkp: false,
                  isActive: true,
                  paymentTermDays: 30,
                });
                setModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('master.suppliers.add')}
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder={bi('Cari kode atau nama supplier...', 'Search supplier code or name...')}
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label={bi('Filter status', 'Status filter')} value={isActiveFilter} onChange={(e) => lp.setParam('isActive', e.target.value)} className="w-36">
          <option value="">{t('common.allStatus')}</option>
          <option value="true">{t('common.active')}</option>
          <option value="false">{t('common.inactive')}</option>
        </Select>
        <PartnerCategoryFilter type="SUPPLIER" value={categoryFilter} onChange={(v) => lp.setParam('partnerCategoryId', v)} />
      </DataTableToolbar>

      <DataTable
        columns={columns}
        data={listQuery.data?.items ?? []}
        label={t('master.suppliers.title')}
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
        title={editing ? `${bi('Edit Supplier', 'Edit Supplier')}: ${editing.code}` : t('master.suppliers.add')}
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit" form="supplier-form" loading={saveMutation.isPending}>{t('common.save')}</Button>
          </>
        }
      >
        <form id="supplier-form" onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="sup-code" label={t('common.code')} required error={form.formState.errors.code?.message}>
              <Input id="sup-code" placeholder="SUP-001" {...form.register('code')} />
            </FormField>
            <FormField id="sup-term" label={bi('Termin Pembayaran (Hari)', 'Payment Terms (Days)')} required error={form.formState.errors.paymentTermDays?.message}>
              <Input id="sup-term" type="number" min={0} max={365} {...form.register('paymentTermDays')} />
            </FormField>
          </div>
          <FormField id="sup-name" label={bi('Nama Supplier', 'Supplier Name')} required error={form.formState.errors.name?.message}>
            <Input id="sup-name" placeholder="PT Sumber Makmur" {...form.register('name')} />
          </FormField>
          <FormField id="sup-category" label={bi('Kategori', 'Category')}>
            <PartnerCategorySelect
              id="sup-category"
              type="SUPPLIER"
              value={form.watch('partnerCategoryId')}
              onChange={(v) => form.setValue('partnerCategoryId', v, { shouldDirty: true })}
              keepId={editing?.partnerCategoryId}
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="sup-city" label={bi('Kota', 'City')}>
              <Input id="sup-city" {...form.register('city')} />
            </FormField>
            <FormField id="sup-phone" label={bi('Telepon', 'Phone')}>
              <Input id="sup-phone" type="tel" {...form.register('phone')} />
            </FormField>
            <FormField id="sup-email" label="Email">
              <Input id="sup-email" type="email" {...form.register('email')} />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="sup-cp" label={bi('Kontak PIC', 'Contact Person')}>
              <Input id="sup-cp" {...form.register('contactPerson')} />
            </FormField>
            <FormField id="sup-nitku" label={bi('NITKU (22 digit)', 'NITKU (22 digits)')} error={form.formState.errors.nitku?.message}>
              <Input id="sup-nitku" placeholder="0123456789012345000000" {...form.register('nitku')} />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="sup-taxtype" label={bi('Jenis Identitas Pajak', 'Tax ID Type')} error={form.formState.errors.taxIdType?.message}>
              <Select id="sup-taxtype" {...form.register('taxIdType')}>
                <option value="">{bi('— Tidak ada —', '— None —')}</option>
                {TAX_ID_TYPES.map((type) => (
                  <option key={type} value={type}>{bi(...TAX_ID_TYPE_LABELS[type])}</option>
                ))}
              </Select>
            </FormField>
            <FormField id="sup-taxnum" label={bi('Nomor Identitas Pajak', 'Tax ID Number')} error={form.formState.errors.taxIdNumber?.message}>
              <Input id="sup-taxnum" placeholder={bi('16 digit untuk NPWP/NIK', '16 digits for NPWP/NIK')} {...form.register('taxIdNumber')} />
            </FormField>
          </div>
          <FormField id="sup-addr" label={bi('Alamat', 'Address')}>
            <Textarea id="sup-addr" {...form.register('address')} />
          </FormField>
          <div className="flex flex-wrap gap-6 text-sm">
            <label className="flex items-center gap-2">
              <Checkbox {...form.register('isPkp')} />
              {bi('Pengusaha Kena Pajak (PKP)', 'Taxable Entity (PKP)')}
            </label>
            <label className="flex items-center gap-2">
              <Checkbox {...form.register('isActive')} />
              {t('common.active')}
            </label>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && deleteMutation.mutate(deleting.id)}
        title={bi('Hapus Supplier?', 'Delete Supplier?')}
        description={bi(
          `Supplier "${deleting?.name ?? ''}" hanya dapat dihapus jika tidak dipakai oleh PO atau tagihan aktif.`,
          `Supplier "${deleting?.name ?? ''}" can only be deleted if unused by active POs or bills.`,
        )}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
