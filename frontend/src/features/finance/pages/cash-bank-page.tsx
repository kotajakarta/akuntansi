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
import { Checkbox, Input, Select } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { ApiError, apiDelete, apiGet, apiList, apiPatch, apiPost } from '@/lib/api-client';
import { useT } from '@/lib/i18n/translations';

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
  code: z.string().trim().min(1, 'Kode wajib diisi').max(20),
  name: z.string().trim().min(1, 'Nama akun wajib diisi').max(100),
  accountId: z.string().min(1, 'Akun COA wajib dipilih'),
  bankName: z.string().max(100).optional(),
  accountNumber: z.string().max(50).optional(),
  isActive: z.boolean(),
});

type CashBankForm = z.infer<typeof cashBankSchema>;

export default function CashBankPage(): ReactNode {
  const { t } = useT();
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
      toast.success(editing ? 'Akun kas/bank diperbarui' : 'Akun kas/bank dibuat');
      setModalOpen(false);
      void qc.invalidateQueries({ queryKey: ['cash-bank-accounts'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal menyimpan akun kas/bank'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiDelete(`/cash-bank-accounts/${id}`),
    onSuccess: () => {
      toast.success('Akun kas/bank dihapus');
      setDeleting(null);
      void qc.invalidateQueries({ queryKey: ['cash-bank-accounts'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal menghapus akun kas/bank'),
  });

  const columns: ColumnDef<CashBankAccountItem>[] = [
    {
      accessorKey: 'code',
      header: 'Kode',
      cell: ({ row }) => <span className="font-mono text-xs font-semibold">{row.original.code}</span>,
    },
    {
      accessorKey: 'name',
      header: 'Nama Akun',
    },
    {
      id: 'bank',
      header: 'Bank / No. Rekening',
      cell: ({ row }) => [row.original.bankName, row.original.accountNumber].filter(Boolean).join(' · ') || '-',
    },
    {
      id: 'coa',
      header: 'Akun COA',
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
      header: 'Status',
      cell: ({ row }) => <ActiveBadge active={row.original.isActive} />,
    },
    {
      id: 'actions',
      header: 'Aksi',
      meta: { align: 'right' },
      cell: ({ row }) => (
        <PermissionGate permission="finance.cashbank">
          <div className="flex items-center justify-end gap-1">
            <Button size="icon" variant="ghost" title="Edit" onClick={() => openEdit(row.original)}>
              <Pencil className="h-4 w-4" />
            </Button>
            <Button size="icon" variant="ghost" title="Hapus" onClick={() => setDeleting(row.original)}>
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
        searchPlaceholder="Cari kode atau nama kas/bank..."
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      />

      <DataTable
        label="Tabel Kas dan Bank"
        columns={columns}
        data={listQuery.data?.items ?? []}
        meta={listQuery.data?.meta}
        isLoading={listQuery.isLoading}
        onPageChange={lp.setPage}
        hasActiveFilter={lp.hasActiveFilter}
        onResetFilter={lp.resetAll}
        emptyTitle="Belum ada akun kas/bank"
        emptyDescription="Tambahkan akun kas atau rekening bank untuk transaksi pembayaran AP/AR."
      />

      <ModalDialog open={modalOpen} onClose={() => setModalOpen(false)} title={editing ? 'Edit Kas/Bank' : 'Tambah Kas/Bank'} size="md">
        <form onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="cb-code" label="Kode" required error={form.formState.errors.code?.message}>
              <Input id="cb-code" placeholder="BCA-OPS" {...form.register('code')} />
            </FormField>
            <FormField id="cb-name" label="Nama Akun" required error={form.formState.errors.name?.message}>
              <Input id="cb-name" placeholder="Bank BCA Operasional" {...form.register('name')} />
            </FormField>
          </div>
          <FormField id="cb-coa" label="Akun COA (Aset Postable)" required error={form.formState.errors.accountId?.message}>
            <Select id="cb-coa" {...form.register('accountId')}>
              <option value="">— Pilih Akun COA —</option>
              {(coaQuery.data ?? []).map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name}
                </option>
              ))}
            </Select>
          </FormField>
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="cb-bank" label="Nama Bank">
              <Input id="cb-bank" placeholder="BCA" {...form.register('bankName')} />
            </FormField>
            <FormField id="cb-accno" label="Nomor Rekening">
              <Input id="cb-accno" placeholder="1234567890" {...form.register('accountNumber')} />
            </FormField>
          </div>
          <label className="inline-flex items-center gap-2 text-sm text-fg">
            <Checkbox {...form.register('isActive')} />
            <span>Akun aktif</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
              Batal
            </Button>
            <Button type="submit" loading={saveMutation.isPending}>
              Simpan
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
        confirmLabel="Hapus"
        title={`Hapus ${deleting?.name ?? ''}?`}
        description="Akun kas/bank yang sudah digunakan dalam pembayaran tidak dapat dihapus."
      />
    </div>
  );
}
