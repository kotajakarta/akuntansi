import { useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { CreditCard, Pencil, Plus, Trash2 } from 'lucide-react';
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
import { formatCurrency } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import type { PriceListItem } from '@/features/master-data/pricing/pages/price-lists-page';
import { buildPartnerPayload, partnerBaseSchema, TAX_ID_TYPES, type PartnerBaseValues, type TaxIdType } from '../../tax-identity.schema';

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
  paymentTermDays: number;
  creditLimit: string;
  priceListId: string | null;
  priceList?: { id: string; code: string; name: string } | null;
  isActive: boolean;
};

const termsSchema = z.object({
  creditLimit: z.string().regex(/^\d{1,16}(\.\d{1,2})?$/, 'Angka ≥ 0 (maks 2 desimal)'),
  paymentTermDays: z.coerce.number().int().min(0).max(365),
  priceListId: z.string().optional(),
});

type TermsForm = z.infer<typeof termsSchema>;

export default function CustomersPage(): ReactNode {
  const { t } = useT();
  const lp = useListParams({ sortBy: 'code', sortOrder: 'asc' });
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CustomerItem | null>(null);
  const [termsTarget, setTermsTarget] = useState<CustomerItem | null>(null);
  const [deleting, setDeleting] = useState<CustomerItem | null>(null);

  const isActiveFilter = lp.get('isActive');

  const listQuery = useQuery({
    queryKey: ['customers', 'list', lp.page, lp.limit, lp.search, lp.sortBy, lp.sortOrder, isActiveFilter],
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
      toast.success(editing ? 'Customer diperbarui' : 'Customer ditambahkan');
      void qc.invalidateQueries({ queryKey: ['customers'] });
      setModalOpen(false);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal menyimpan customer'),
  });

  const termsMutation = useMutation({
    mutationFn: (v: TermsForm) =>
      apiPatch<CustomerItem>(`/customers/${termsTarget!.id}/terms`, {
        creditLimit: v.creditLimit,
        paymentTermDays: v.paymentTermDays,
        priceListId: v.priceListId ? v.priceListId : null,
      }),
    onSuccess: () => {
      toast.success('Termin & batas kredit diperbarui');
      void qc.invalidateQueries({ queryKey: ['customers'] });
      setTermsTarget(null);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal memperbarui termin'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiDelete(`/customers/${id}`),
    onSuccess: () => {
      toast.success('Customer dihapus');
      void qc.invalidateQueries({ queryKey: ['customers'] });
      setDeleting(null);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal menghapus customer'),
  });

  const columns: ColumnDef<CustomerItem, unknown>[] = [
    { accessorKey: 'code', header: 'Kode', meta: { sortKey: 'code' }, cell: ({ row }) => <span className="font-mono text-xs font-medium">{row.original.code}</span> },
    {
      accessorKey: 'name',
      header: 'Nama Customer',
      meta: { sortKey: 'name' },
      cell: ({ row }) => (
        <div>
          <p className="font-medium text-fg">{row.original.name}</p>
          <p className="text-xs text-fg-muted">{[row.original.city, row.original.phone].filter(Boolean).join(' · ') || '-'}</p>
        </div>
      ),
    },
    {
      id: 'tax',
      header: 'Pajak',
      cell: ({ row }) => <Badge variant={row.original.isPkp ? 'success' : 'neutral'}>{row.original.isPkp ? 'PKP' : 'Non-PKP'}</Badge>,
    },
    {
      id: 'creditLimit',
      header: 'Batas Kredit',
      meta: { align: 'right' },
      cell: ({ row }) => (Number(row.original.creditLimit) === 0 ? 'Tanpa batas' : formatCurrency(row.original.creditLimit)),
    },
    { id: 'term', header: 'Termin', meta: { align: 'right' }, cell: ({ row }) => `${row.original.paymentTermDays} hari` },
    { id: 'status', header: 'Status', cell: ({ row }) => <ActiveBadge active={row.original.isActive} /> },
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
              aria-label={`Atur termin ${row.original.name}`}
              title="Termin & Batas Kredit"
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
              aria-label={`Hapus ${row.original.name}`}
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
                  isPkp: false,
                  isActive: true,
                });
                setModalOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Tambah Customer
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder="Cari kode atau nama customer..."
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label="Filter status" value={isActiveFilter} onChange={(e) => lp.setParam('isActive', e.target.value)} className="w-36">
          <option value="">Semua Status</option>
          <option value="true">Aktif</option>
          <option value="false">Nonaktif</option>
        </Select>
      </DataTableToolbar>

      <DataTable
        columns={columns}
        data={listQuery.data?.items ?? []}
        label="Daftar Customer"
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
        title={editing ? `Edit Customer: ${editing.code}` : 'Tambah Customer'}
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>Batal</Button>
            <Button type="submit" form="customer-form" loading={saveMutation.isPending}>Simpan</Button>
          </>
        }
      >
        <form id="customer-form" onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="cust-code" label="Kode" required error={form.formState.errors.code?.message}>
              <Input id="cust-code" placeholder="CUST-001" {...form.register('code')} />
            </FormField>
            <FormField id="cust-name" label="Nama Customer" required error={form.formState.errors.name?.message}>
              <Input id="cust-name" placeholder="CV Maju Bersama" {...form.register('name')} />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="cust-city" label="Kota">
              <Input id="cust-city" {...form.register('city')} />
            </FormField>
            <FormField id="cust-phone" label="Telepon">
              <Input id="cust-phone" type="tel" {...form.register('phone')} />
            </FormField>
            <FormField id="cust-email" label="Email">
              <Input id="cust-email" type="email" {...form.register('email')} />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="cust-cp" label="Kontak PIC">
              <Input id="cust-cp" {...form.register('contactPerson')} />
            </FormField>
            <FormField id="cust-nitku" label="NITKU (22 digit)" error={form.formState.errors.nitku?.message}>
              <Input id="cust-nitku" {...form.register('nitku')} />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="cust-taxtype" label="Jenis Identitas Pajak" error={form.formState.errors.taxIdType?.message}>
              <Select id="cust-taxtype" {...form.register('taxIdType')}>
                <option value="">— Tidak ada —</option>
                {TAX_ID_TYPES.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </Select>
            </FormField>
            <FormField id="cust-taxnum" label="Nomor Identitas Pajak" error={form.formState.errors.taxIdNumber?.message}>
              <Input id="cust-taxnum" {...form.register('taxIdNumber')} />
            </FormField>
          </div>
          <FormField id="cust-addr" label="Alamat">
            <Textarea id="cust-addr" {...form.register('address')} />
          </FormField>
          <div className="flex flex-wrap gap-6 text-sm">
            <label className="flex items-center gap-2">
              <Checkbox {...form.register('isPkp')} />
              PKP
            </label>
            <label className="flex items-center gap-2">
              <Checkbox {...form.register('isActive')} />
              Aktif
            </label>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(termsTarget)}
        onClose={() => setTermsTarget(null)}
        title={`Termin & Kredit: ${termsTarget?.name ?? ''}`}
        description="Hanya dapat diubah oleh Finance atau Manager (customers.terms)."
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setTermsTarget(null)}>Batal</Button>
            <Button type="submit" form="customer-terms-form" loading={termsMutation.isPending}>Simpan</Button>
          </>
        }
      >
        <form id="customer-terms-form" onSubmit={termsForm.handleSubmit((v) => termsMutation.mutate(v))} className="space-y-4">
          <FormField id="ct-limit" label="Batas Kredit (IDR)" required hint="0 berarti tanpa batas kredit." error={termsForm.formState.errors.creditLimit?.message}>
            <Input id="ct-limit" inputMode="decimal" {...termsForm.register('creditLimit')} />
          </FormField>
          <FormField id="ct-term" label="Termin Pembayaran (Hari)" required error={termsForm.formState.errors.paymentTermDays?.message}>
            <Input id="ct-term" type="number" min={0} max={365} {...termsForm.register('paymentTermDays')} />
          </FormField>
          <FormField id="ct-pl" label="Daftar Harga Khusus">
            <Select id="ct-pl" {...termsForm.register('priceListId')}>
              <option value="">— Harga Dasar Produk —</option>
              {(priceListsQuery.data?.items ?? []).map((pl) => (
                <option key={pl.id} value={pl.id}>
                  {pl.code} — {pl.name}
                </option>
              ))}
            </Select>
          </FormField>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && deleteMutation.mutate(deleting.id)}
        title="Hapus Customer?"
        description={`Customer "${deleting?.name ?? ''}" hanya dapat dihapus jika tidak dipakai oleh SO atau invoice aktif.`}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
