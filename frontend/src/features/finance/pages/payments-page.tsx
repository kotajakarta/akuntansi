import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowDownLeft, ArrowUpRight, CheckCircle2, Eye, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableToolbar, useListParams } from '@/components/data-table/data-table-toolbar';
import { PageHeader } from '@/components/layout/page-header';
import { DocStatusBadge } from '@/components/shared/doc-status-badge';
import { FormField, PermissionGate } from '@/components/shared/shared';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input, Select } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { Badge } from '@/components/ui/primitives';
import { ApiError, apiDelete, apiList, apiPost } from '@/lib/api-client';
import { formatCurrency, formatDate } from '@/lib/format';
import type { SupplierBillItem } from '@/features/purchasing/pages/supplier-bills-page';
import type { SalesInvoiceItem } from '@/features/sales/pages/sales-invoices-page';
import type { CashBankAccountItem } from './cash-bank-page';

interface PaymentItem {
  id: string;
  number: string;
  direction: 'IN' | 'OUT';
  date: string;
  amount: string;
  reference: string | null;
  status: string;
  cashBankAccount: { id: string; code: string; name: string };
  supplier: { id: string; code: string; name: string } | null;
  customer: { id: string; code: string; name: string } | null;
  allocations: Array<{
    id: string;
    amount: string;
    supplierBill: { id: string; number: string } | null;
    salesInvoice: { id: string; number: string } | null;
  }>;
}

interface PartnerOption {
  id: string;
  code: string;
  name: string;
}

interface AllocRow {
  docId: string;
  docNumber: string;
  outstanding: number;
  amount: string;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function PaymentsPage(): ReactNode {
  const lp = useListParams({ sortOrder: 'desc' });
  const qc = useQueryClient();
  const directionFilter = lp.get('direction');
  const statusFilter = lp.get('status');

  const [createOpen, setCreateOpen] = useState(false);
  const [direction, setDirection] = useState<'IN' | 'OUT'>('IN');
  const [date, setDate] = useState(todayIso());
  const [cashBankAccountId, setCashBankAccountId] = useState('');
  const [partnerId, setPartnerId] = useState('');
  const [reference, setReference] = useState('');
  const [allocRows, setAllocRows] = useState<AllocRow[]>([]);
  const [viewing, setViewing] = useState<PaymentItem | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    doc: PaymentItem;
    action: 'post' | 'cancel' | 'delete';
  } | null>(null);

  const listQuery = useQuery({
    queryKey: ['payments', 'list', lp.page, lp.limit, lp.search, lp.sortOrder, directionFilter, statusFilter],
    queryFn: ({ signal }) =>
      apiList<PaymentItem>(
        '/payments',
        {
          page: lp.page,
          limit: lp.limit,
          search: lp.search || undefined,
          sortOrder: lp.sortOrder,
          direction: directionFilter || undefined,
          status: statusFilter || undefined,
        },
        signal,
      ),
  });

  const cashBanksQuery = useQuery({
    queryKey: ['cash-bank-accounts', 'options'],
    enabled: createOpen,
    queryFn: () => apiList<CashBankAccountItem>('/cash-bank-accounts', { limit: 100, isActive: true }),
  });

  const suppliersQuery = useQuery({
    queryKey: ['suppliers', 'options'],
    enabled: createOpen && direction === 'OUT',
    queryFn: () => apiList<PartnerOption>('/suppliers', { limit: 100, isActive: true }),
  });

  const customersQuery = useQuery({
    queryKey: ['customers', 'options'],
    enabled: createOpen && direction === 'IN',
    queryFn: () => apiList<PartnerOption>('/customers', { limit: 100, isActive: true }),
  });

  const openDocsQuery = useQuery({
    queryKey: ['payments', 'open-docs', direction, partnerId],
    enabled: createOpen && Boolean(partnerId),
    queryFn: async () => {
      if (direction === 'OUT') {
        const res = await apiList<SupplierBillItem>('/supplier-bills', {
          limit: 100,
          supplierId: partnerId,
          status: 'POSTED',
        });
        const rows = res.items
          .filter((b) => Number(b.outstanding) > 0)
          .map((b) => ({
            docId: b.id,
            docNumber: b.number,
            outstanding: Number(b.outstanding),
            amount: '0',
          }));
        setAllocRows(rows);
        return rows;
      }
      const res = await apiList<SalesInvoiceItem>('/sales-invoices', {
        limit: 100,
        customerId: partnerId,
        status: 'POSTED',
      });
      const rows = res.items
        .filter((inv) => Number(inv.outstanding) > 0)
        .map((inv) => ({
          docId: inv.id,
          docNumber: inv.number,
          outstanding: Number(inv.outstanding),
          amount: '0',
        }));
      setAllocRows(rows);
      return rows;
    },
  });

  const totalAllocated = allocRows.reduce((acc, r) => acc + (Number(r.amount) || 0), 0);

  const invalidate = (): void => {
    void qc.invalidateQueries({ queryKey: ['payments'] });
    void qc.invalidateQueries({ queryKey: ['supplier-bills'] });
    void qc.invalidateQueries({ queryKey: ['sales-invoices'] });
  };

  const createMutation = useMutation({
    mutationFn: () => {
      const activeAllocs = allocRows.filter((r) => Number(r.amount) > 0);
      return apiPost<PaymentItem>('/payments', {
        direction,
        date,
        cashBankAccountId,
        ...(direction === 'OUT' ? { supplierId: partnerId } : { customerId: partnerId }),
        amount: totalAllocated.toFixed(2),
        reference: reference.trim() || undefined,
        allocations: activeAllocs.map((r) =>
          direction === 'OUT'
            ? { supplierBillId: r.docId, amount: Number(r.amount).toFixed(2) }
            : { salesInvoiceId: r.docId, amount: Number(r.amount).toFixed(2) },
        ),
      });
    },
    onSuccess: () => {
      toast.success('Pembayaran berhasil dibuat');
      setCreateOpen(false);
      setPartnerId('');
      setReference('');
      setAllocRows([]);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal membuat pembayaran'),
  });

  const actionMutation = useMutation({
    mutationFn: async ({ doc, action }: { doc: PaymentItem; action: 'post' | 'cancel' | 'delete' }) => {
      if (action === 'delete') return apiDelete(`/payments/${doc.id}`);
      return apiPost(`/payments/${doc.id}/${action}`);
    },
    onSuccess: (_d, vars) => {
      const label = { post: 'diposting (jurnal kas/bank & pelunasan)', cancel: 'dibatalkan', delete: 'dihapus' }[vars.action];
      toast.success(`Pembayaran ${vars.doc.number} berhasil ${label}`);
      setConfirmAction(null);
      setViewing(null);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : 'Gagal memproses pembayaran'),
  });

  const columns: ColumnDef<PaymentItem>[] = [
    {
      accessorKey: 'number',
      header: 'Nomor',
      cell: ({ row }) => <span className="font-mono text-xs font-semibold">{row.original.number}</span>,
    },
    {
      accessorKey: 'direction',
      header: 'Arah',
      cell: ({ row }) =>
        row.original.direction === 'IN' ? (
          <Badge variant="success">
            <ArrowDownLeft className="h-3 w-3" /> Terima (AR)
          </Badge>
        ) : (
          <Badge variant="warning">
            <ArrowUpRight className="h-3 w-3" /> Bayar (AP)
          </Badge>
        ),
    },
    {
      accessorKey: 'date',
      header: 'Tanggal',
      cell: ({ row }) => formatDate(row.original.date),
    },
    {
      id: 'partner',
      header: 'Partner',
      cell: ({ row }) => row.original.customer?.name ?? row.original.supplier?.name ?? '-',
    },
    {
      accessorKey: 'cashBankAccount.name',
      header: 'Kas / Bank',
      cell: ({ row }) => `${row.original.cashBankAccount.code} — ${row.original.cashBankAccount.name}`,
    },
    {
      accessorKey: 'amount',
      header: 'Nominal',
      meta: { align: 'right' },
      cell: ({ row }) => <span className="font-mono font-medium">{formatCurrency(row.original.amount)}</span>,
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ row }) => <DocStatusBadge status={row.original.status} />,
    },
    {
      id: 'actions',
      header: 'Aksi',
      meta: { align: 'right' },
      cell: ({ row }) => {
        const doc = row.original;
        return (
          <div className="flex items-center justify-end gap-1">
            <Button size="icon" variant="ghost" title="Detail" onClick={() => setViewing(doc)}>
              <Eye className="h-4 w-4" />
            </Button>
            {doc.status === 'DRAFT' && (
              <PermissionGate permission="finance.payment">
                <Button size="icon" variant="ghost" title="Posting" onClick={() => setConfirmAction({ doc, action: 'post' })}>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                </Button>
                <Button size="icon" variant="ghost" title="Hapus" onClick={() => setConfirmAction({ doc, action: 'delete' })}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </PermissionGate>
            )}
            {(doc.status === 'DRAFT' || doc.status === 'POSTED') && (
              <PermissionGate permission="finance.payment">
                <Button size="icon" variant="ghost" title="Batalkan" onClick={() => setConfirmAction({ doc, action: 'cancel' })}>
                  <X className="h-4 w-4 text-fg-muted" />
                </Button>
              </PermissionGate>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pembayaran Hutang & Piutang"
        description="Catat penerimaan pelunasan piutang (AR) dan pembayaran hutang supplier (AP) dengan alokasi multi-dokumen."
        actions={
          <PermissionGate permission="finance.payment">
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Buat Pembayaran
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder="Cari nomor pembayaran..."
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label="Filter arah" className="w-40" value={directionFilter} onChange={(e) => lp.setParam('direction', e.target.value)}>
          <option value="">Semua Arah</option>
          <option value="IN">Terima (AR)</option>
          <option value="OUT">Bayar (AP)</option>
        </Select>
        <Select aria-label="Filter status" className="w-40" value={statusFilter} onChange={(e) => lp.setParam('status', e.target.value)}>
          <option value="">Semua Status</option>
          <option value="DRAFT">Draft</option>
          <option value="POSTED">Diposting</option>
          <option value="CANCELLED">Dibatalkan</option>
        </Select>
      </DataTableToolbar>

      <DataTable
        label="Tabel Pembayaran"
        columns={columns}
        data={listQuery.data?.items ?? []}
        meta={listQuery.data?.meta}
        isLoading={listQuery.isLoading}
        onPageChange={lp.setPage}
        hasActiveFilter={lp.hasActiveFilter}
        onResetFilter={lp.resetAll}
        emptyTitle="Belum ada pembayaran"
        emptyDescription="Buat pembayaran baru untuk melunasi invoice piutang atau tagihan hutang."
      />

      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title="Buat Pembayaran AP/AR" size="lg">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="pay-dir" label="Jenis Pembayaran" required>
              <Select
                id="pay-dir"
                value={direction}
                onChange={(e) => {
                  setDirection(e.target.value as 'IN' | 'OUT');
                  setPartnerId('');
                  setAllocRows([]);
                }}
              >
                <option value="IN">Penerimaan Piutang (IN / Customer)</option>
                <option value="OUT">Pembayaran Hutang (OUT / Supplier)</option>
              </Select>
            </FormField>
            <FormField id="pay-date" label="Tanggal" required>
              <Input id="pay-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </FormField>
            <FormField id="pay-cb" label="Akun Kas / Bank" required>
              <Select id="pay-cb" value={cashBankAccountId} onChange={(e) => setCashBankAccountId(e.target.value)}>
                <option value="">— Pilih Kas/Bank —</option>
                {(cashBanksQuery.data?.items ?? []).map((cb) => (
                  <option key={cb.id} value={cb.id}>
                    {cb.code} — {cb.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="pay-partner" label={direction === 'IN' ? 'Customer' : 'Supplier'} required>
              <Select id="pay-partner" value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
                <option value="">— Pilih {direction === 'IN' ? 'Customer' : 'Supplier'} —</option>
                {((direction === 'IN' ? customersQuery.data?.items : suppliersQuery.data?.items) ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="pay-ref" label="Referensi Transfer / Cek" className="sm:col-span-2">
              <Input id="pay-ref" placeholder="TRF-BCA-20261221" value={reference} onChange={(e) => setReference(e.target.value)} />
            </FormField>
          </div>

          {openDocsQuery.isLoading ? (
            <p className="text-xs text-fg-muted">Memuat dokumen belum lunas...</p>
          ) : allocRows.length > 0 ? (
            <div className="space-y-2">
              <p className="text-sm font-medium text-fg">Alokasi Dokumen Belum Lunas</p>
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border text-fg-muted">
                    <th className="py-1.5">Nomor Dokumen</th>
                    <th className="py-1.5 text-right">Sisa Tagihan</th>
                    <th className="py-1.5 text-right w-40">Nominal Bayar</th>
                    <th className="py-1.5 text-right w-20" />
                  </tr>
                </thead>
                <tbody>
                  {allocRows.map((row, i) => (
                    <tr key={row.docId} className="border-b border-border/60">
                      <td className="py-2 font-mono">{row.docNumber}</td>
                      <td className="py-2 text-right font-mono">{formatCurrency(row.outstanding)}</td>
                      <td className="py-2 text-right">
                        <Input
                          value={row.amount}
                          onChange={(e) =>
                            setAllocRows((prev) => prev.map((x, idx) => (idx === i ? { ...x, amount: e.target.value } : x)))
                          }
                        />
                      </td>
                      <td className="py-2 text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setAllocRows((prev) =>
                              prev.map((x, idx) => (idx === i ? { ...x, amount: String(row.outstanding) } : x)),
                            )
                          }
                        >
                          Lunas
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="flex justify-end rounded-md bg-surface-subtle p-2.5 text-sm font-semibold">
                Total Alokasi: <span className="ml-2 font-mono">{formatCurrency(totalAllocated)}</span>
              </div>
            </div>
          ) : partnerId ? (
            <p className="text-xs text-fg-muted">Tidak ada dokumen belum lunas untuk partner ini.</p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Batal
            </Button>
            <Button
              disabled={!cashBankAccountId || !partnerId || totalAllocated <= 0}
              loading={createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              Simpan Draft Pembayaran
            </Button>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog open={Boolean(viewing)} onClose={() => setViewing(null)} title={viewing ? `Detail ${viewing.number}` : ''} size="md">
        {viewing && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-md bg-surface-subtle p-3">
              <div>
                <p className="text-xs text-fg-muted">Partner</p>
                <p className="font-medium">{viewing.customer?.name ?? viewing.supplier?.name}</p>
                <p className="text-xs text-fg-muted">Kas/Bank: {viewing.cashBankAccount.name}</p>
              </div>
              <div>
                <p className="text-xs text-fg-muted">Total & Status</p>
                <p className="font-mono font-semibold">{formatCurrency(viewing.amount)}</p>
                <DocStatusBadge status={viewing.status} />
              </div>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-fg-muted">
                  <th className="py-2">Dokumen Dialokasikan</th>
                  <th className="py-2 text-right">Nominal</th>
                </tr>
              </thead>
              <tbody>
                {viewing.allocations.map((a) => (
                  <tr key={a.id} className="border-b border-border/60">
                    <td className="py-2 font-mono">{a.salesInvoice?.number ?? a.supplierBill?.number ?? '-'}</td>
                    <td className="py-2 text-right font-mono">{formatCurrency(a.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => confirmAction && actionMutation.mutate(confirmAction)}
        loading={actionMutation.isPending}
        destructive={confirmAction?.action !== 'post'}
        confirmLabel={confirmAction ? { post: 'Posting', cancel: 'Batalkan', delete: 'Hapus' }[confirmAction.action] : 'Ya'}
        title={
          confirmAction
            ? `${{ post: 'Posting', cancel: 'Batalkan', delete: 'Hapus' }[confirmAction.action]} ${confirmAction.doc.number}?`
            : ''
        }
        description="Posting pembayaran akan langsung memperbarui status pelunasan tagihan/invoice dan menjurnal kas/bank."
      />
    </div>
  );
}
