import { useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { CreditCard, Pencil, Plus, Trash2 } from 'lucide-react';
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
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { Badge } from '@/components/ui/primitives';
import { ApiError, apiDelete, apiList, apiPatch, apiPost } from '@/lib/api-client';
import { formatCurrency } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import type { PriceListItem } from '@/features/master-data/pricing/pages/price-lists-page';
import { buildPartnerPayload, partnerBaseSchema, TAX_ID_TYPE_LABELS, TAX_ID_TYPES, type PartnerBaseValues, type TaxIdType } from '../../tax-identity.schema';
import { TranslatedOption, TranslatedText } from '@/components/shared/translated-text';
import { PartnerCategoryFilter, PartnerCategorySelect } from '../../partner-category-field';

export type CustomerItem = {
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
  creditLimit: string;
  priceListId: string | null;
  priceList?: { id: string; code: string; name: string } | null;
  isActive: boolean;
};

const termsSchema = z.object({
  creditLimit: z.string().regex(/^\d{1,16}(\.\d{1,2})?$/, vmsg('Angka ≥ 0 (maks 2 desimal)', 'Number ≥ 0 (max 2 decimals)')),
  paymentTermDays: z.coerce.number().int().min(0).max(365),
  priceListId: z.string().optional(),
});

type TermsForm = z.infer<typeof termsSchema>;

export default function CustomersPage(): ReactNode {
  const { t, bi } = useT();
  const lp = useListParams({ sortBy: 'code', sortOrder: 'asc' });
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerItem | null>(null);
  const [termsTarget, setTermsTarget] = useState<CustomerItem | null>(null);
  const [deleting, setDeleting] = useState<CustomerItem | null>(null);

  const isActiveFilter = lp.get('isActive');
  const categoryFilter = lp.get('partnerCategoryId');

  const listQuery = useQuery({
    queryKey: ['customers', 'list', lp.page, lp.limit, lp.search, lp.sortBy, lp.sortOrder, isActiveFilter, categoryFilter],
    queryFn: ({ signal }) =>
      apiList<CustomerItem>(
        '/customers',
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

  const priceListsQuery = useQuery({
    queryKey: ['price-lists', 'options'],
    queryFn: () => apiList<PriceListItem>('/price-lists', { limit: 100, isActive: true }),
    staleTime: 60_000,
  });

  const form = useForm<PartnerBaseValues>({
    resolver: zodResolver(partnerBaseSchema),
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
    },
  });

  const termsForm = useForm<TermsForm>({
    resolver: zodResolver(termsSchema) as never,
    defaultValues: { creditLimit: '0', paymentTermDays: 0, priceListId: '' },
  });

  const saveMutation = useMutation({
    mutationFn: async (v: PartnerBaseValues) => {
      const payload = buildPartnerPayload(v);
      return editing
        ? apiPatch<CustomerItem>(`/customers/${editing.id}`, payload)
        : apiPost<CustomerItem>('/customers', payload);
    },
    onSuccess: () => {
      toast.success(editing ? bi('Customer diperbarui', 'Customer updated') : bi('Customer ditambahkan', 'Customer added'));
      void qc.invalidateQueries({ queryKey: ['customers'] });
      setModalOpen(false);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menyimpan customer', 'Failed to save customer')),
  });

  const termsMutation = useMutation({
    mutationFn: (v: TermsForm) =>
      apiPatch<CustomerItem>(`/customers/${termsTarget!.id}/terms`, {
        creditLimit: v.creditLimit,
        paymentTermDays: v.paymentTermDays,
        priceListId: v.priceListId ? v.priceListId : null,
      }),
    onSuccess: () => {
      toast.success(bi('Termin & batas kredit diperbarui', 'Terms & credit limit updated'));
      void qc.invalidateQueries({ queryKey: ['customers'] });
      setTermsTarget(null);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal memperbarui termin', 'Failed to update terms')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiDelete(`/customers/${id}`),
    onSuccess: () => {
      toast.success(bi('Customer dihapus', 'Customer deleted'));
      void qc.invalidateQueries({ queryKey: ['customers'] });
      setDeleting(null);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menghapus customer', 'Failed to delete customer')),
  });

  const columns: ColumnDef<CustomerItem, unknown>[] = [
    { accessorKey: 'code', header: t('common.code'), meta: { sortKey: 'code' }, cell: ({ row }) => <span className="font-mono text-xs font-medium">{row.original.code}</span> },
    {
      accessorKey: 'name',
      header: bi('Nama Customer', 'Customer Name'),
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
      header: bi('Pajak', 'Tax'),
      cell: ({ row }) => <Badge variant={row.original.isPkp ? 'success' : 'neutral'}>{row.original.isPkp ? 'PKP' : 'Non-PKP'}</Badge>,
    },
    {
      id: 'creditLimit',
      header: bi('Batas Kredit', 'Credit Limit'),
      meta: { align: 'right' },
      cell: ({ row }) => (Number(row.original.creditLimit) === 0 ? bi('Tanpa batas', 'Unlimited') : formatCurrency(row.original.creditLimit)),
    },
    { id: 'term', header: bi('Termin', 'Terms'), meta: { align: 'right' }, cell: ({ row }) => `${row.original.paymentTermDays} ${t('common.days')}` },
    { id: 'status', header: t('common.status'), cell: ({ row }) => <ActiveBadge active={row.original.isActive} /> },
    {
      id: 'actions',
      header: '',
      meta: { align: 'right' },
      cell: ({ row }) => (
        <div className="inline-flex items-center gap-1">
          <PermissionGate permission="customers.terms">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => {
                setTermsTarget(row.original);
                termsForm.reset({
                  creditLimit: row.original.creditLimit,
                  paymentTermDays: row.original.paymentTermDays,
                  priceListId: row.original.priceListId ?? '',
                });
              }}
              aria-label={`${bi('Atur termin', 'Set terms for')} ${row.original.name}`}
              title={bi('Termin & Batas Kredit', 'Terms & Credit Limit')}
              className="h-8 w-8"
            >
              <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </PermissionGate>
          <PermissionGate permission="customers.manage">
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
        title={t('master.customers.title')}
        description={t('master.customers.desc')}
        actions={
          <PermissionGate permission="customers.manage">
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
                });
                setModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('master.customers.add')}
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder={bi('Cari kode atau nama customer...', 'Search customer code or name...')}
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label={bi('Filter status', 'Status filter')} value={isActiveFilter} onChange={(e) => lp.setParam('isActive', e.target.value)} className="w-36">
          <option value="">{t('common.allStatus')}</option>
          <option value="true">{t('common.active')}</option>
          <option value="false">{t('common.inactive')}</option>
        </Select>
        <PartnerCategoryFilter type="CUSTOMER" value={categoryFilter} onChange={(v) => lp.setParam('partnerCategoryId', v)} />
      </DataTableToolbar>

      <DataTable
        columns={columns}
        data={listQuery.data?.items ?? []}
        label={t('master.customers.title')}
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
        title={editing ? `${bi('Edit Customer', 'Edit Customer')}: ${editing.code}` : t('master.customers.add')}
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit" form="customer-form" loading={saveMutation.isPending}>{t('common.save')}</Button>
          </>
        }
      >
        <form id="customer-form" onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="cust-code" label={t('common.code')} required error={form.formState.errors.code?.message}>
              <Input id="cust-code" placeholder="CUST-001" {...form.register('code')} />
            </FormField>
            <FormField id="cust-name" label={bi('Nama Customer', 'Customer Name')} required error={form.formState.errors.name?.message}>
              <Input id="cust-name" placeholder="CV Maju Bersama" {...form.register('name')} />
            </FormField>
          </div>
          <FormField id="cust-category" label={bi('Kategori', 'Category')}>
            <PartnerCategorySelect
              id="cust-category"
              type="CUSTOMER"
              value={form.watch('partnerCategoryId')}
              onChange={(v) => form.setValue('partnerCategoryId', v, { shouldDirty: true })}
              keepId={editing?.partnerCategoryId}
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="cust-city" label={bi('Kota', 'City')}>
              <Input id="cust-city" {...form.register('city')} />
            </FormField>
            <FormField id="cust-phone" label={bi('Telepon', 'Phone')}>
              <Input id="cust-phone" type="tel" {...form.register('phone')} />
            </FormField>
            <FormField id="cust-email" label="Email">
              <Input id="cust-email" type="email" {...form.register('email')} />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="cust-cp" label={bi('Kontak PIC', 'Contact Person')}>
              <Input id="cust-cp" {...form.register('contactPerson')} />
            </FormField>
            <FormField id="cust-nitku" label={bi('NITKU (22 digit)', 'NITKU (22 digits)')} error={form.formState.errors.nitku?.message}>
              <Input id="cust-nitku" {...form.register('nitku')} />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="cust-taxtype" label={bi('Jenis Identitas Pajak', 'Tax ID Type')} error={form.formState.errors.taxIdType?.message}>
              <Select id="cust-taxtype" {...form.register('taxIdType')}>
                <option value="">{bi('— Tidak ada —', '— None —')}</option>
                {TAX_ID_TYPES.map((type) => (
                  <option key={type} value={type}>{bi(...TAX_ID_TYPE_LABELS[type])}</option>
                ))}
              </Select>
            </FormField>
            <FormField id="cust-taxnum" label={bi('Nomor Identitas Pajak', 'Tax ID Number')} error={form.formState.errors.taxIdNumber?.message}>
              <Input id="cust-taxnum" {...form.register('taxIdNumber')} />
            </FormField>
          </div>
          <FormField id="cust-addr" label={bi('Alamat', 'Address')}>
            <Textarea id="cust-addr" {...form.register('address')} />
          </FormField>
          <div className="flex flex-wrap gap-6 text-sm">
            <label className="flex items-center gap-2">
              <Checkbox {...form.register('isPkp')} />
              PKP
            </label>
            <label className="flex items-center gap-2">
              <Checkbox {...form.register('isActive')} />
              {t('common.active')}
            </label>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(termsTarget)}
        onClose={() => setTermsTarget(null)}
        title={`${bi('Termin & Kredit', 'Terms & Credit')}: ${termsTarget?.name ?? ''}`}
        description={bi('Hanya dapat diubah oleh Finance atau Manager (customers.terms).', 'Can only be modified by Finance or Manager (customers.terms).')}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setTermsTarget(null)}>{t('common.cancel')}</Button>
            <Button type="submit" form="customer-terms-form" loading={termsMutation.isPending}>{t('common.save')}</Button>
          </>
        }
      >
        <form id="customer-terms-form" onSubmit={termsForm.handleSubmit((v) => termsMutation.mutate(v))} className="space-y-4">
          <FormField id="ct-limit" label={bi('Batas Kredit (IDR)', 'Credit Limit (IDR)')} required hint={bi('0 berarti tanpa batas kredit.', '0 means unlimited credit.')} error={termsForm.formState.errors.creditLimit?.message}>
            <Input id="ct-limit" inputMode="decimal" {...termsForm.register('creditLimit')} />
          </FormField>
          <FormField id="ct-term" label={bi('Termin Pembayaran (Hari)', 'Payment Terms (Days)')} required error={termsForm.formState.errors.paymentTermDays?.message}>
            <Input id="ct-term" type="number" min={0} max={365} {...termsForm.register('paymentTermDays')} />
          </FormField>
          <FormField id="ct-pl" label={bi('Daftar Harga Khusus', 'Custom Price List')}>
            <Select id="ct-pl" {...termsForm.register('priceListId')}>
              <option value="">{bi('— Harga Dasar Produk —', '— Product Base Price —')}</option>
              {(priceListsQuery.data?.items ?? []).map((pl) => (
                <TranslatedOption key={pl.id} value={pl.id} prefix={`${pl.code} — `} text={pl.name} />
              ))}
            </Select>
          </FormField>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && deleteMutation.mutate(deleting.id)}
        title={bi('Hapus Customer?', 'Delete Customer?')}
        description={bi(
          `Customer "${deleting?.name ?? ''}" hanya dapat dihapus jika tidak dipakai oleh SO atau invoice aktif.`,
          `Customer "${deleting?.name ?? ''}" can only be deleted if unused by active SOs or invoices.`,
        )}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
