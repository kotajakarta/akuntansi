import { useMemo, useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { DataTableToolbar } from '@/components/data-table/data-table-toolbar';
import { PageHeader } from '@/components/layout/page-header';
import { ActiveBadge, ErrorState, FormField, PermissionGate } from '@/components/shared/shared';
import { TranslatedOption, TranslatedText } from '@/components/shared/translated-text';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { Badge } from '@/components/ui/primitives';
import { ApiError, apiDelete, apiGet, apiPatch, apiPost } from '@/lib/api-client';
import { vmsg } from '@/lib/i18n/validation';
import { useT } from '@/lib/i18n/translations';
import { hasPermission } from '@/lib/permissions';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth.store';
import { ACCOUNT_TYPES, buildCoaTree, normalBalanceOf, type AccountType, type CoaAccount, type NormalBalance } from '../coa-tree';

type MappingKey =
  | 'INVENTORY'
  | 'GRNI'
  | 'AP'
  | 'AR'
  | 'SALES'
  | 'SALES_DISCOUNT'
  | 'SALES_RETURN'
  | 'COGS'
  | 'PPN_IN'
  | 'PPN_OUT'
  | 'INVENTORY_ADJUSTMENT'
  | 'ROUNDING';

type MappingItem = { key: MappingKey; account: { id: string; code: string; name: string } | null };

type Tab = 'accounts' | 'mappings';

const TYPE_LABELS: Record<AccountType, readonly [string, string]> = {
  ASSET: ['Aset', 'Asset'],
  LIABILITY: ['Liabilitas', 'Liability'],
  EQUITY: ['Ekuitas', 'Equity'],
  REVENUE: ['Pendapatan', 'Revenue'],
  EXPENSE: ['Beban', 'Expense'],
};

const BALANCE_LABELS: Record<NormalBalance, readonly [string, string]> = {
  DEBIT: ['Debit', 'Debit'],
  CREDIT: ['Kredit', 'Credit'],
};

const MAPPING_LABELS: Record<MappingKey, readonly [string, string, string, string]> = {
  INVENTORY: ['Persediaan Barang', 'Inventory', 'Nilai stok saat barang diterima/dikirim.', 'Stock value when goods are received/delivered.'],
  GRNI: ['Barang Diterima Belum Ditagih', 'Goods Received Not Invoiced', 'Penampung penerimaan barang sebelum tagihan supplier.', 'Holds goods receipts until the supplier bill.'],
  AP: ['Hutang Usaha', 'Accounts Payable', 'Tagihan supplier dan pembayarannya.', 'Supplier bills and their payments.'],
  AR: ['Piutang Usaha', 'Accounts Receivable', 'Faktur penjualan dan penerimaannya.', 'Sales invoices and their receipts.'],
  SALES: ['Penjualan', 'Sales', 'Pendapatan dari faktur penjualan.', 'Revenue from sales invoices.'],
  SALES_DISCOUNT: ['Diskon Penjualan', 'Sales Discount', 'Potongan harga pada faktur.', 'Discounts on invoices.'],
  SALES_RETURN: ['Retur Penjualan', 'Sales Return', 'Pengurang penjualan dari retur.', 'Sales reduction from returns.'],
  COGS: ['Harga Pokok Penjualan', 'Cost of Goods Sold', 'Biaya barang yang terjual.', 'Cost of goods sold.'],
  PPN_IN: ['PPN Masukan', 'Input VAT', 'PPN dari pembelian.', 'VAT on purchases.'],
  PPN_OUT: ['PPN Keluaran', 'Output VAT', 'PPN dari penjualan.', 'VAT on sales.'],
  INVENTORY_ADJUSTMENT: ['Selisih Penyesuaian Stok', 'Stock Adjustment Difference', 'Selisih dari stock opname/penyesuaian.', 'Differences from stock counts/adjustments.'],
  ROUNDING: ['Pembulatan', 'Rounding', 'Selisih pembulatan nominal.', 'Amount rounding differences.'],
};

const schema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._-]{1,30}$/, vmsg('Huruf, angka, titik, strip, atau garis bawah (maks 30)', 'Letters, numbers, dot, dash, or underscore (max 30)')),
  name: z.string().trim().min(1, vmsg('Nama wajib diisi', 'Name is required')).max(150),
  type: z.enum(['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE']),
  normalBalance: z.enum(['DEBIT', 'CREDIT']),
  parentId: z.string(),
  isPostable: z.boolean(),
  isActive: z.boolean(),
});

type FormValues = z.infer<typeof schema>;

const emptyForm = (): FormValues => ({
  code: '',
  name: '',
  type: 'ASSET',
  normalBalance: 'DEBIT',
  parentId: '',
  isPostable: true,
  isActive: true,
});

/** Id akun beserta seluruh sub-akunnya (tidak boleh dipilih sebagai induknya sendiri). */
function selfAndDescendants(accounts: readonly CoaAccount[], id: string): Set<string> {
  const result = new Set<string>([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const a of accounts) {
      if (a.parentId && result.has(a.parentId) && !result.has(a.id)) {
        result.add(a.id);
        grew = true;
      }
    }
  }
  return result;
}

export default function CoaPage(): ReactNode {
  const { t, bi } = useT();
  const qc = useQueryClient();
  const roles = useAuthStore((s) => s.user?.roles);
  const canManage = hasPermission(roles, 'finance.coa');
  const [tab, setTab] = useState<Tab>('accounts');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<CoaAccount | null>(null);
  const [deleting, setDeleting] = useState<CoaAccount | null>(null);

  const typeLabel = (type: AccountType): string => bi(...TYPE_LABELS[type]);

  const accountsQuery = useQuery({
    queryKey: ['accounts', 'coa'],
    queryFn: async ({ signal }) => (await apiGet<CoaAccount[]>('/accounts', undefined, signal)).data,
  });
  const mappingsQuery = useQuery({
    queryKey: ['account-mappings'],
    queryFn: async ({ signal }) => (await apiGet<MappingItem[]>('/account-mappings', undefined, signal)).data,
    enabled: tab === 'mappings',
  });

  const accounts = useMemo(() => accountsQuery.data ?? [], [accountsQuery.data]);
  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = accounts.filter(
      (a) =>
        (!typeFilter || a.type === typeFilter) &&
        (!statusFilter || String(a.isActive) === statusFilter) &&
        (!q || a.code.toLowerCase().includes(q) || a.name.toLowerCase().includes(q)),
    );
    return buildCoaTree(filtered);
  }, [accounts, search, typeFilter, statusFilter]);
  const hasActiveFilter = Boolean(search || typeFilter || statusFilter);
  const postableAccounts = useMemo(() => accounts.filter((a) => a.isPostable && a.isActive), [accounts]);

  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: emptyForm() });
  const formType = form.watch('type');
  const parentOptions = useMemo(() => {
    const excluded = editing ? selfAndDescendants(accounts, editing.id) : new Set<string>();
    return buildCoaTree(accounts.filter((a) => !a.isPostable && a.type === formType && !excluded.has(a.id)));
  }, [accounts, editing, formType]);

  const invalidateAccounts = (): void => {
    void qc.invalidateQueries({ queryKey: ['accounts'] });
    void qc.invalidateQueries({ queryKey: ['account-mappings'] });
  };

  const saveMutation = useMutation({
    mutationFn: async (values: FormValues) => {
      const payload = {
        code: values.code.trim().toUpperCase(),
        name: values.name.trim(),
        type: values.type,
        normalBalance: values.normalBalance,
        parentId: values.parentId || null,
        isPostable: values.isPostable,
        isActive: values.isActive,
      };
      if (editing) return apiPatch<CoaAccount>(`/accounts/${editing.id}`, payload);
      return apiPost<CoaAccount>('/accounts', payload);
    },
    onSuccess: () => {
      toast.success(editing ? bi('Akun diperbarui', 'Account updated') : bi('Akun ditambahkan', 'Account added'));
      invalidateAccounts();
      setModalOpen(false);
      setEditing(null);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menyimpan akun', 'Failed to save account')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiDelete(`/accounts/${id}`),
    onSuccess: () => {
      toast.success(bi('Akun dihapus', 'Account deleted'));
      invalidateAccounts();
      setDeleting(null);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menghapus akun', 'Failed to delete account')),
  });

  const mappingMutation = useMutation({
    mutationFn: ({ key, accountId }: { key: MappingKey; accountId: string }) =>
      apiPatch<MappingItem>(`/account-mappings/${key}`, { accountId }),
    onSuccess: () => {
      toast.success(bi('Pemetaan akun diperbarui', 'Account mapping updated'));
      void qc.invalidateQueries({ queryKey: ['account-mappings'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : bi('Gagal menyimpan pemetaan akun', 'Failed to save account mapping'));
      void qc.invalidateQueries({ queryKey: ['account-mappings'] });
    },
  });

  const openCreate = (): void => {
    setEditing(null);
    form.reset(emptyForm());
    setModalOpen(true);
  };

  const openEdit = (item: CoaAccount): void => {
    setEditing(item);
    form.reset({
      code: item.code,
      name: item.name,
      type: item.type,
      normalBalance: item.normalBalance,
      parentId: item.parentId ?? '',
      isPostable: item.isPostable,
      isActive: item.isActive,
    });
    setModalOpen(true);
  };

  const lockedByJournal = Boolean(editing?.hasJournals);
  const typeField = form.register('type');

  const tabs: { id: Tab; label: string }[] = [
    { id: 'accounts', label: bi('Bagan Akun', 'Chart of Accounts') },
    { id: 'mappings', label: bi('Pemetaan Akun', 'Account Mapping') },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('finance.coa.title')}
        description={t('finance.coa.desc')}
        actions={
          tab === 'accounts' ? (
            <PermissionGate permission="finance.coa">
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                {bi('Tambah Akun', 'Add Account')}
              </Button>
            </PermissionGate>
          ) : null
        }
      />

      <div role="tablist" aria-label={bi('Bagian COA', 'COA sections')} className="inline-flex rounded-lg border border-border bg-surface-subtle p-1">
        {tabs.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              'rounded-md px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer',
              tab === id ? 'bg-surface text-fg shadow-sm' : 'text-fg-muted hover:text-fg',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'accounts' ? (
        <>
          <DataTableToolbar
            searchValue={search}
            onSearchChange={setSearch}
            searchPlaceholder={bi('Cari kode atau nama akun...', 'Search account code or name...')}
            hasActiveFilter={hasActiveFilter}
            onReset={() => {
              setSearch('');
              setTypeFilter('');
              setStatusFilter('');
            }}
          >
            <Select aria-label={bi('Filter tipe akun', 'Account type filter')} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="w-40">
              <option value="">{bi('Semua Tipe', 'All Types')}</option>
              {ACCOUNT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {typeLabel(type)}
                </option>
              ))}
            </Select>
            <Select aria-label={bi('Filter status', 'Status filter')} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-36">
              <option value="">{t('common.allStatus')}</option>
              <option value="true">{t('common.active')}</option>
              <option value="false">{t('common.inactive')}</option>
            </Select>
          </DataTableToolbar>

          {accountsQuery.error ? (
            <ErrorState onRetry={() => void accountsQuery.refetch()} />
          ) : (
            <div tabIndex={0} role="region" aria-label={bi('Daftar akun', 'Account list')} className="table-wrapper">
              <table aria-label={bi('Bagan Akun', 'Chart of Accounts')} className="text-left text-[13px]">
                <thead className="bg-surface-subtle/75 text-[11px] font-semibold uppercase tracking-[0.05em] text-fg-subtle">
                  <tr>
                    <th scope="col" className="border-b border-border px-4 py-2.5 whitespace-nowrap">{t('common.code')}</th>
                    <th scope="col" className="border-b border-border px-4 py-2.5">{t('common.name')}</th>
                    <th scope="col" className="border-b border-border px-4 py-2.5">{bi('Tipe', 'Type')}</th>
                    <th scope="col" className="border-b border-border px-4 py-2.5">{bi('Saldo Normal', 'Normal Balance')}</th>
                    <th scope="col" className="border-b border-border px-4 py-2.5">{bi('Jenis', 'Kind')}</th>
                    <th scope="col" className="border-b border-border px-4 py-2.5">{t('common.status')}</th>
                    <th scope="col" className="border-b border-border px-4 py-2.5">
                      <span className="sr-only">{bi('Aksi', 'Actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70 bg-surface">
                  {accountsQuery.isLoading ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-fg-muted">
                        {bi('Memuat akun...', 'Loading accounts...')}
                      </td>
                    </tr>
                  ) : rows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-6 text-center text-fg-muted">
                        {hasActiveFilter ? bi('Tidak ada akun yang cocok dengan filter.', 'No accounts match the filter.') : bi('Belum ada akun.', 'No accounts yet.')}
                      </td>
                    </tr>
                  ) : (
                    rows.map(({ item, depth }) => (
                      <tr key={item.id} data-testid={`coa-row-${item.id}`} data-depth={depth} className="transition-colors duration-100 hover:bg-surface-subtle/60">
                        <td className="px-4 py-2.5 align-middle font-mono text-xs font-medium whitespace-nowrap">{item.code}</td>
                        <td className="px-4 py-2.5 align-middle text-fg">
                          <span style={{ paddingLeft: `${depth * 1.25}rem` }} className={cn('inline-block', !item.isPostable && 'font-semibold')}>
                            <TranslatedText text={item.name} />
                          </span>
                        </td>
                        <td className="px-4 py-2.5 align-middle text-fg-muted">{typeLabel(item.type)}</td>
                        <td className="px-4 py-2.5 align-middle text-fg-muted">{bi(...BALANCE_LABELS[item.normalBalance])}</td>
                        <td className="px-4 py-2.5 align-middle">
                          <Badge variant={item.isPostable ? 'info' : 'neutral'}>{item.isPostable ? bi('Posting', 'Postable') : bi('Header', 'Header')}</Badge>
                        </td>
                        <td className="px-4 py-2.5 align-middle">
                          <ActiveBadge active={item.isActive} />
                        </td>
                        <td className="px-4 py-2.5 align-middle text-right">
                          <PermissionGate permission="finance.coa">
                            <div className="inline-flex items-center gap-1">
                              <Button variant="ghost" size="icon" onClick={() => openEdit(item)} aria-label={`Edit ${item.name}`} className="h-8 w-8">
                                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => setDeleting(item)}
                                aria-label={`${bi('Hapus', 'Delete')} ${item.name}`}
                                className="h-8 w-8 text-destructive hover:text-destructive"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </Button>
                            </div>
                          </PermissionGate>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : mappingsQuery.error ? (
        <ErrorState onRetry={() => void mappingsQuery.refetch()} />
      ) : (
        <div className="rounded-xl border border-border bg-surface shadow-[var(--shadow-xs)]">
          <p className="border-b border-border px-4 py-3 text-sm text-fg-muted">
            {bi(
              'Akun yang dipakai jurnal otomatis saat dokumen diposting. Hanya akun posting yang aktif yang bisa dipilih.',
              'Accounts used by automatic journals when documents are posted. Only active postable accounts can be chosen.',
            )}
          </p>
          {mappingsQuery.isLoading ? (
            <p className="px-4 py-6 text-center text-sm text-fg-muted">{bi('Memuat pemetaan...', 'Loading mappings...')}</p>
          ) : (
            <ul className="divide-y divide-border/70">
              {(mappingsQuery.data ?? []).map((mapping) => {
                const [labelId, labelEn, hintId, hintEn] = MAPPING_LABELS[mapping.key];
                const selectId = `mapping-${mapping.key}`;
                const current = mapping.account;
                const options = current && !postableAccounts.some((a) => a.id === current.id) ? [current, ...postableAccounts] : postableAccounts;
                return (
                  <li key={mapping.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-[220px]">
                      <label htmlFor={selectId} className="text-sm font-medium text-fg">
                        {bi(labelId, labelEn)}
                      </label>
                      <p className="text-xs text-fg-muted">{bi(hintId, hintEn)}</p>
                    </div>
                    <Select
                      id={selectId}
                      value={current?.id ?? ''}
                      disabled={!canManage || mappingMutation.isPending}
                      onChange={(e) => e.target.value && mappingMutation.mutate({ key: mapping.key, accountId: e.target.value })}
                      className={cn('w-full sm:w-80', !current && 'border-destructive')}
                    >
                      {!current ? <option value="">{bi('— Belum diatur —', '— Not set —')}</option> : null}
                      {options.map((a) => (
                        <TranslatedOption key={a.id} value={a.id} text={a.name} prefix={`${a.code} · `} />
                      ))}
                    </Select>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? bi('Edit Akun', 'Edit Account') : bi('Tambah Akun', 'Add Account')}
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="coa-form" loading={saveMutation.isPending}>
              {t('common.save')}
            </Button>
          </>
        }
      >
        <form id="coa-form" onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="coa-code" label={t('common.code')} required error={form.formState.errors.code?.message}>
              <Input id="coa-code" placeholder="1-1210" {...form.register('code')} />
            </FormField>
            <FormField id="coa-name" label={t('common.name')} required error={form.formState.errors.name?.message}>
              <Input id="coa-name" placeholder={bi('Bank BCA', 'BCA Bank')} {...form.register('name')} />
            </FormField>
            <FormField
              id="coa-type"
              label={bi('Tipe', 'Type')}
              required
              hint={lockedByJournal ? bi('Terkunci: akun sudah berjurnal.', 'Locked: account already has journals.') : undefined}
            >
              {editing && lockedByJournal ? (
                <Input id="coa-type" value={typeLabel(editing.type)} readOnly disabled />
              ) : (
              <Select
                id="coa-type"
                {...typeField}
                onChange={(e) => {
                  void typeField.onChange(e);
                  const next = e.target.value as AccountType;
                  form.setValue('normalBalance', normalBalanceOf(next));
                  form.setValue('parentId', '');
                }}
              >
                {ACCOUNT_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {typeLabel(type)}
                  </option>
                ))}
              </Select>
              )}
            </FormField>
            <FormField id="coa-balance" label={bi('Saldo Normal', 'Normal Balance')} required>
              {editing && lockedByJournal ? (
                <Input id="coa-balance" value={bi(...BALANCE_LABELS[editing.normalBalance])} readOnly disabled />
              ) : (
                <Select id="coa-balance" {...form.register('normalBalance')}>
                  <option value="DEBIT">{bi(...BALANCE_LABELS.DEBIT)}</option>
                  <option value="CREDIT">{bi(...BALANCE_LABELS.CREDIT)}</option>
                </Select>
              )}
            </FormField>
          </div>
          <FormField
            id="coa-parent"
            label={bi('Akun Induk', 'Parent Account')}
            hint={bi('Hanya akun header dengan tipe yang sama.', 'Only header accounts of the same type.')}
          >
            <Select id="coa-parent" {...form.register('parentId')}>
              <option value="">{bi('— Tanpa induk (akun utama) —', '— No parent (top level) —')}</option>
              {parentOptions.map(({ item, depth }) => (
                <TranslatedOption key={item.id} value={item.id} text={item.name} prefix={`${'\u00a0\u00a0'.repeat(depth)}${item.code} · `} />
              ))}
            </Select>
          </FormField>
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm text-fg">
              <Checkbox {...form.register('isPostable')} />
              {bi('Akun posting (bisa dipakai di jurnal)', 'Postable account (usable in journals)')}
            </label>
            <label className="flex items-center gap-2 text-sm text-fg">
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
        title={bi('Hapus Akun?', 'Delete Account?')}
        description={bi(
          `Akun "${deleting?.code ?? ''} ${deleting?.name ?? ''}" akan dihapus. Akun yang sudah berjurnal, dipakai pemetaan/kas-bank, atau punya sub-akun tidak bisa dihapus — nonaktifkan saja.`,
          `Account "${deleting?.code ?? ''} ${deleting?.name ?? ''}" will be deleted. Accounts with journals, used by mappings/cash-bank, or with sub-accounts cannot be deleted — deactivate them instead.`,
        )}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
