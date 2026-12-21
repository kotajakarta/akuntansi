import { useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Pencil, Plus } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { vmsg } from '@/lib/i18n/validation';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableToolbar, useListParams } from '@/components/data-table/data-table-toolbar';
import { PageHeader } from '@/components/layout/page-header';
import { ActiveBadge, FormField, PermissionGate } from '@/components/shared/shared';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { ApiError, apiList, apiPatch, apiPost } from '@/lib/api-client';
import { formatDate } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';

export type TaxRateItem = {
  id: string;
  code: string;
  name: string;
  ratePercent: string;
  dppNumerator: number;
  dppDenominator: number;
  validFrom: string;
  validTo: string | null;
  isActive: boolean;
};

const createTaxSchema = z.object({
  code: z.string().trim().min(2, vmsg('Minimal 2 karakter', 'At least 2 characters')).max(30),
  name: z.string().trim().min(1, vmsg('Nama wajib diisi', 'Name is required')).max(100),
  ratePercent: z.string().regex(/^\d{1,2}(\.\d{1,2})?$/, vmsg('Format 0-99.99', 'Format 0-99.99')),
  dppNumerator: z.coerce.number().int().min(1).max(1000),
  dppDenominator: z.coerce.number().int().min(1).max(1000),
  validFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, vmsg('Format YYYY-MM-DD', 'Format YYYY-MM-DD')),
  validTo: z.string().optional(),
});

const editTaxSchema = z.object({
  name: z.string().trim().min(1, vmsg('Nama wajib diisi', 'Name is required')).max(100),
  validTo: z.string().optional(),
  isActive: z.boolean(),
});

type CreateTaxForm = z.infer<typeof createTaxSchema>;
type EditTaxForm = z.infer<typeof editTaxSchema>;

export default function TaxRatesPage(): ReactNode {
  const { t, bi } = useT();
  const lp = useListParams({ sortBy: 'code', sortOrder: 'asc' });
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<TaxRateItem | null>(null);

  const isActiveFilter = lp.get('isActive');

  const listQuery = useQuery({
    queryKey: ['tax-rates', 'list', lp.page, lp.limit, lp.search, lp.sortBy, lp.sortOrder, isActiveFilter],
    queryFn: ({ signal }) =>
      apiList<TaxRateItem>(
        '/tax-rates',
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

  const createForm = useForm<CreateTaxForm>({
    resolver: zodResolver(createTaxSchema) as never,
    defaultValues: { code: '', name: '', ratePercent: '12', dppNumerator: 11, dppDenominator: 12, validFrom: '2025-01-01', validTo: '' },
  });

  const editForm = useForm<EditTaxForm>({
    resolver: zodResolver(editTaxSchema),
    defaultValues: { name: '', validTo: '', isActive: true },
  });

  const createMutation = useMutation({
    mutationFn: (v: CreateTaxForm) =>
      apiPost<TaxRateItem>('/tax-rates', {
        ...v,
        code: v.code.trim().toUpperCase(),
        validTo: v.validTo?.trim() ? v.validTo.trim() : undefined,
      }),
    onSuccess: () => {
      toast.success(bi('Tarif pajak ditambahkan', 'Tax rate added'));
      void qc.invalidateQueries({ queryKey: ['tax-rates'] });
      setCreateOpen(false);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal membuat tarif pajak', 'Failed to create tax rate')),
  });

  const editMutation = useMutation({
    mutationFn: (v: EditTaxForm) =>
      apiPatch<TaxRateItem>(`/tax-rates/${editing!.id}`, {
        name: v.name.trim(),
        validTo: v.validTo?.trim() ? v.validTo.trim() : null,
        isActive: v.isActive,
      }),
    onSuccess: () => {
      toast.success(bi('Tarif pajak diperbarui', 'Tax rate updated'));
      void qc.invalidateQueries({ queryKey: ['tax-rates'] });
      setEditing(null);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal memperbarui tarif pajak', 'Failed to update tax rate')),
  });

  const columns: ColumnDef<TaxRateItem, unknown>[] = [
    { accessorKey: 'code', header: 'Kode', meta: { sortKey: 'code' }, cell: ({ row }) => <span className="font-mono text-xs font-medium">{row.original.code}</span> },
    { accessorKey: 'name', header: bi('Nama Tarif', 'Rate Name'), meta: { sortKey: 'name' } },
    { id: 'rate', header: bi('Tarif', 'Rate'), meta: { align: 'right' }, cell: ({ row }) => `${row.original.ratePercent}%` },
    { id: 'dpp', header: bi('Faktor DPP', 'DPP Factor'), meta: { align: 'right' }, cell: ({ row }) => `${row.original.dppNumerator}/${row.original.dppDenominator}` },
    {
      id: 'period',
      header: bi('Masa Berlaku', 'Validity'),
      meta: { sortKey: 'validFrom' },
      cell: ({ row }) => `${formatDate(row.original.validFrom)} – ${row.original.validTo ? formatDate(row.original.validTo) : bi('Terbuka', 'Open')}`,
    },
    { id: 'status', header: t('common.status'), cell: ({ row }) => <ActiveBadge active={row.original.isActive} /> },
    {
      id: 'actions',
      header: '',
      meta: { align: 'right' },
      cell: ({ row }) => (
        <PermissionGate permission="master.manage">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => {
              setEditing(row.original);
              editForm.reset({
                name: row.original.name,
                validTo: row.original.validTo ? row.original.validTo.slice(0, 10) : '',
                isActive: row.original.isActive,
              });
            }}
            aria-label={`Edit ${row.original.name}`}
            className="h-8 w-8"
          >
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </PermissionGate>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('master.taxRates.title')}
        description={t('master.taxRates.desc')}
        actions={
          <PermissionGate permission="master.manage">
            <Button
              onClick={() => {
                createForm.reset({ code: '', name: '', ratePercent: '12', dppNumerator: 11, dppDenominator: 12, validFrom: new Date().toISOString().slice(0, 10), validTo: '' });
                setCreateOpen(true);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('master.taxRates.add')}
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder={bi('Cari kode atau nama tarif...', 'Search tax code or name...')}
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
        label={t('master.taxRates.title')}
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
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t('master.taxRates.add')}
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit" form="create-tax-form" loading={createMutation.isPending}>{t('common.save')}</Button>
          </>
        }
      >
        <form id="create-tax-form" onSubmit={createForm.handleSubmit((v) => createMutation.mutate(v))} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="tax-code" label={t('common.code')} required error={createForm.formState.errors.code?.message}>
              <Input id="tax-code" placeholder="PPN12_DPP1112" {...createForm.register('code')} />
            </FormField>
            <FormField id="tax-rate" label={bi('Tarif (%)', 'Rate (%)')} required error={createForm.formState.errors.ratePercent?.message}>
              <Input id="tax-rate" placeholder="12" {...createForm.register('ratePercent')} />
            </FormField>
          </div>
          <FormField id="tax-name" label={bi('Nama Tarif', 'Tax Name')} required error={createForm.formState.errors.name?.message}>
            <Input id="tax-name" placeholder="PPN 12% (DPP 11/12)" {...createForm.register('name')} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="tax-num" label={bi('Pembilang DPP', 'DPP Numerator')} required error={createForm.formState.errors.dppNumerator?.message}>
              <Input id="tax-num" type="number" min={1} max={1000} {...createForm.register('dppNumerator')} />
            </FormField>
            <FormField id="tax-den" label={bi('Penyebut DPP', 'DPP Denominator')} required error={createForm.formState.errors.dppDenominator?.message}>
              <Input id="tax-den" type="number" min={1} max={1000} {...createForm.register('dppDenominator')} />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="tax-from" label={bi('Berlaku Dari', 'Valid From')} required error={createForm.formState.errors.validFrom?.message}>
              <Input id="tax-from" type="date" {...createForm.register('validFrom')} />
            </FormField>
            <FormField id="tax-to" label={bi('Berlaku Sampai (opsional)', 'Valid To (optional)')}>
              <Input id="tax-to" type="date" {...createForm.register('validTo')} />
            </FormField>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={`${bi('Edit Tarif', 'Edit Tax Rate')} ${editing?.code ?? ''}`}
        description={bi('Hanya nama, batas masa berlaku, dan status aktif yang dapat diubah.', 'Only name, validity end date, and active status can be changed.')}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setEditing(null)}>{t('common.cancel')}</Button>
            <Button type="submit" form="edit-tax-form" loading={editMutation.isPending}>{t('common.save')}</Button>
          </>
        }
      >
        <form id="edit-tax-form" onSubmit={editForm.handleSubmit((v) => editMutation.mutate(v))} className="space-y-4">
          <FormField id="etax-name" label={bi('Nama Tarif', 'Tax Name')} required error={editForm.formState.errors.name?.message}>
            <Input id="etax-name" {...editForm.register('name')} />
          </FormField>
          <FormField id="etax-to" label={bi('Berlaku Sampai', 'Valid To')}>
            <Input id="etax-to" type="date" {...editForm.register('validTo')} />
          </FormField>
          <label className="flex items-center gap-2 text-sm text-fg">
            <Checkbox {...editForm.register('isActive')} />
            {t('common.active')}
          </label>
        </form>
      </ModalDialog>
    </div>
  );
}
