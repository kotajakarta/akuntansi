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
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { ApiError, apiDelete, apiGet, apiList, apiPatch, apiPost } from '@/lib/api-client';
import { useT } from '@/lib/i18n/translations';
import { TranslatedOption } from '@/components/shared/translated-text';

export interface CashBankAccountItem {
  id: string;
  code: string;
  name: string;
  accountId: string;
  bankName: string | null;
  accountNumber: string | null;
  isActive: boolean;
  account?: { id: string; code: string; name: string };
}

interface CoaOption {
  id: string;
  code: string;
  name: string;
}

const cashBankSchema = z.object({
  code: z.string().trim().min(1, vmsg('Kode wajib diisi', 'Code is required')).max(20),
  name: z.string().trim().min(1, vmsg('Nama akun wajib diisi', 'Account name is required')).max(100),
  accountId: z.string().min(1, vmsg('Akun COA wajib dipilih', 'COA account is required')),
  bankName: z.string().max(100).optional(),
  accountNumber: z.string().max(50).optional(),
  isActive: z.boolean(),
});

type CashBankForm = z.infer<typeof cashBankSchema>;

export default function CashBankPage(): ReactNode {
  const { t, bi } = useT();
  const lp = useListParams({ sortOrder: 'asc' });
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CashBankAccountItem | null>(null);
  const [deleting, setDeleting] = useState<CashBankAccountItem | null>(null);

  const listQuery = useQuery({
    queryKey: ['cash-bank-accounts', 'list', lp.page, lp.limit, lp.search],
    queryFn: ({ signal }) =>
      apiList<CashBankAccountItem>(
        '/cash-bank-accounts',
        { page: lp.page, limit: lp.limit, search: lp.search || undefined },
        signal,
      ),
  });

  const coaQuery = useQuery({
    queryKey: ['accounts', 'asset-postable'],
    queryFn: async () => (await apiGet<CoaOption[]>('/accounts', { type: 'ASSET', isPostable: true, isActive: true })).data,
    staleTime: 60_000,
  });

  const form = useForm<CashBankForm>({
    resolver: zodResolver(cashBankSchema),
    defaultValues: { code: '', name: '', accountId: '', bankName: '', accountNumber: '', isActive: true },
  });

  const openCreate = (): void => {
    setEditing(null);
    form.reset({ code: '', name: '', accountId: '', bankName: '', accountNumber: '', isActive: true });
    setModalOpen(true);
  };

  const openEdit = (item: CashBankAccountItem): void => {
    setEditing(item);
    form.reset({
      code: item.code,
      name: item.name,
      accountId: item.accountId,
      bankName: item.bankName ?? '',
      accountNumber: item.accountNumber ?? '',
      isActive: item.isActive,
    });
    setModalOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: (v: CashBankForm) => {
      const payload = {
        code: v.code.trim().toUpperCase(),
        name: v.name.trim(),
        accountId: v.accountId,
        bankName: v.bankName?.trim() || undefined,
        accountNumber: v.accountNumber?.trim() || undefined,
        isActive: v.isActive,
      };
      if (editing) return apiPatch(`/cash-bank-accounts/${editing.id}`, payload);
      return apiPost('/cash-bank-accounts', payload);
    },
    onSuccess: () => {
      toast.success(editing ? bi('Akun kas/bank diperbarui', 'Cash/bank account updated') : bi('Akun kas/bank dibuat', 'Cash/bank account created'));
      setModalOpen(false);
      void qc.invalidateQueries({ queryKey: ['cash-bank-accounts'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menyimpan akun kas/bank', 'Failed to save cash/bank account')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiDelete(`/cash-bank-accounts/${id}`),
    onSuccess: () => {
      toast.success(bi('Akun kas/bank dihapus', 'Cash/bank account deleted'));
      setDeleting(null);
      void qc.invalidateQueries({ queryKey: ['cash-bank-accounts'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menghapus akun kas/bank', 'Failed to delete cash/bank account')),
  });

  const columns: ColumnDef<CashBankAccountItem>[] = [
    {
      accessorKey: 'code',
      header: t('common.code'),
      cell: ({ row }) => <span className="font-mono text-xs font-semibold">{row.original.code}</span>,
    },
    {
      accessorKey: 'name',
      header: bi('Nama Akun', 'Account Name'),
    },
    {
      id: 'bank',
      header: bi('Bank / No. Rekening', 'Bank / Account No.'),
      cell: ({ row }) => [row.original.bankName, row.original.accountNumber].filter(Boolean).join(' · ') || '-',
    },
    {
      id: 'coa',
      header: bi('Akun COA', 'COA Account'),
      cell: ({ row }) =>
        row.original.account ? (
          <span className="font-mono text-xs">
            {row.original.account.code} — {row.original.account.name}
          </span>
        ) : (
          '-'
        ),
    },
    {
      accessorKey: 'isActive',
      header: t('common.status'),
      cell: ({ row }) => <ActiveBadge active={row.original.isActive} />,
    },
    {
      id: 'actions',
      header: t('common.actions'),
      meta: { align: 'right' },
      cell: ({ row }) => (
        <PermissionGate permission="finance.cashbank">
          <div className="flex items-center justify-end gap-1">
            <Button size="icon" variant="ghost" title={t('common.edit')} onClick={() => openEdit(row.original)}>
              <Pencil className="h-4 w-4" />
            </Button>
            <Button size="icon" variant="ghost" title={t('common.delete')} onClick={() => setDeleting(row.original)}>
              <Trash2 className="h-4 w-4 text-destructive" />
            </Button>
          </div>
        </PermissionGate>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('fin.cb.title')}
        description={t('fin.cb.desc')}
        actions={
          <PermissionGate permission="finance.cashbank">
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              {t('fin.cb.add')}
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder={bi('Cari kode atau nama kas/bank...', 'Search cash/bank code or name...')}
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      />

      <DataTable
        label={bi('Tabel Kas dan Bank', 'Cash & bank table')}
        columns={columns}
        data={listQuery.data?.items ?? []}
        meta={listQuery.data?.meta}
        isLoading={listQuery.isLoading}
        onPageChange={lp.setPage}
        hasActiveFilter={lp.hasActiveFilter}
        onResetFilter={lp.resetAll}
        emptyTitle={bi('Belum ada akun kas/bank', 'No cash/bank accounts yet')}
        emptyDescription={bi('Tambahkan akun kas atau rekening bank untuk transaksi pembayaran AP/AR.', 'Add cash or bank accounts for AP/AR payment transactions.')}
      />

      <ModalDialog open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? bi('Edit Kas/Bank', 'Edit Cash/Bank') : t('fin.cb.add')} size="md">
        <form onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="cb-code" label={t('common.code')} required error={form.formState.errors.code?.message}>
              <Input id="cb-code" placeholder="BCA-OPS" {...form.register('code')} />
            </FormField>
            <FormField id="cb-name" label={bi('Nama Akun', 'Account Name')} required error={form.formState.errors.name?.message}>
              <Input id="cb-name" placeholder={bi('Bank BCA Operasional', 'BCA Operational Bank')} {...form.register('name')} />
            </FormField>
          </div>
          <FormField id="cb-coa" label={bi('Akun COA (Aset Postable)', 'COA Account (Postable Asset)')} required error={form.formState.errors.accountId?.message}>
            <Select id="cb-coa" {...form.register('accountId')}>
              <option value="">{bi('— Pilih Akun COA —', '— Select COA Account —')}</option>
              {(coaQuery.data ?? []).map((a) => (
                <TranslatedOption key={a.id} value={a.id} prefix={`${a.code} — `} text={a.name} />
              ))}
            </Select>
          </FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="cb-bank" label={bi('Nama Bank', 'Bank Name')}>
              <Input id="cb-bank" placeholder="BCA" {...form.register('bankName')} />
            </FormField>
            <FormField id="cb-accno" label={bi('Nomor Rekening', 'Account Number')}>
              <Input id="cb-accno" placeholder="1234567890" {...form.register('accountNumber')} />
            </FormField>
          </div>
          <label className="inline-flex items-center gap-2 text-sm text-fg">
            <Checkbox {...form.register('isActive')} />
            <span>{bi('Akun aktif', 'Active account')}</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={saveMutation.isPending}>
              {t('common.save')}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && deleteMutation.mutate(deleting.id)}
        loading={deleteMutation.isPending}
        destructive
        confirmLabel={t('common.delete')}
        title={`${t('common.delete')} ${deleting?.name ?? ''}?`}
        description={bi('Akun kas/bank yang sudah digunakan dalam pembayaran tidak dapat dihapus.', 'Cash/bank accounts already used in payments cannot be deleted.')}
      />
    </div>
  );
}
