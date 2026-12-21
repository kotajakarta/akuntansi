import { useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { CheckCircle2, Eye, Plus, Printer, Trash2, X } from 'lucide-react';
import { Link } from 'react-router-dom';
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
import { ApiError, apiDelete, apiList, apiPost } from '@/lib/api-client';
import { formatDate, formatNumber } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import type { SalesOrderItem } from './sales-orders-page';

export interface DeliveryOrderLineView {
  id: string;
  salesOrderLineId: string;
  qty: string;
  baseQty: string;
  conversionFactor: string;
  invoicedBaseQty: string;
  product: { id: string; sku: string; name: string };
  uom: { id: string; code: string; name: string };
}

export interface DeliveryOrderItem {
  id: string;
  number: string;
  date: string;
  status: string;
  shippingAddress: string | null;
  vehicleNo: string | null;
  driverName: string | null;
  notes: string | null;
  salesOrder: { id: string; number: string; customerId: string };
  warehouse: { id: string; code: string; name: string };
  lines: DeliveryOrderLineView[];
}

interface DraftDoLine {
  salesOrderLineId: string;
  label: string;
  remaining: number;
  qty: string;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function DeliveryOrdersPage(): ReactNode {
  const { t, bi } = useT();
  const lp = useListParams({ sortOrder: 'desc' });
  const qc = useQueryClient();
  const statusFilter = lp.get('status');

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedSoId, setSelectedSoId] = useState('');
  const [date, setDate] = useState(todayIso());
  const [shippingAddress, setShippingAddress] = useState('');
  const [vehicleNo, setVehicleNo] = useState('');
  const [driverName, setDriverName] = useState('');
  const [draftLines, setDraftLines] = useState<DraftDoLine[]>([]);
  const [viewing, setViewing] = useState<DeliveryOrderItem | null>(null);
  const [confirmAction, setConfirmAction] = useState<{
    doc: DeliveryOrderItem;
    action: 'post' | 'cancel' | 'delete';
  } | null>(null);

  const listQuery = useQuery({
    queryKey: ['delivery-orders', 'list', lp.page, lp.limit, lp.search, lp.sortOrder, statusFilter],
    queryFn: ({ signal }) =>
      apiList<DeliveryOrderItem>(
        '/delivery-orders',
        {
          page: lp.page,
          limit: lp.limit,
          search: lp.search || undefined,
          sortOrder: lp.sortOrder,
          status: statusFilter || undefined,
        },
        signal,
      ),
  });

  const shippableSosQuery = useQuery({
    queryKey: ['sales-orders', 'shippable'],
    enabled: createOpen,
    queryFn: async () => {
      const [confirmed, partial] = await Promise.all([
        apiList<SalesOrderItem>('/sales-orders', { limit: 100, status: 'CONFIRMED' }),
        apiList<SalesOrderItem>('/sales-orders', { limit: 100, status: 'PARTIALLY_SHIPPED' }),
      ]);
      return [...confirmed.items, ...partial.items];
    },
  });

  const invalidate = (): void => {
    void qc.invalidateQueries({ queryKey: ['delivery-orders'] });
    void qc.invalidateQueries({ queryKey: ['sales-orders'] });
    void qc.invalidateQueries({ queryKey: ['inventory'] });
  };

  const handleSelectSo = (soId: string): void => {
    setSelectedSoId(soId);
    const so = (shippableSosQuery.data ?? []).find((s) => s.id === soId);
    if (!so) {
      setDraftLines([]);
      return;
    }
    setShippingAddress(so.customer.address ?? '');
    setDraftLines(
      so.lines
        .map((l) => {
          const remaining = Math.max(
            0,
            (Number(l.baseQty) - Number(l.shippedBaseQty)) / (Number(l.conversionFactor) || 1),
          );
          return {
            salesOrderLineId: l.id,
            label: `${l.product.sku} — ${l.product.name} (${l.uom.code})`,
            remaining,
            qty: remaining > 0 ? String(remaining) : '0',
          };
        })
        .filter((l) => l.remaining > 0),
    );
  };

  const createMutation = useMutation({
    mutationFn: () =>
      apiPost<DeliveryOrderItem>('/delivery-orders', {
        salesOrderId: selectedSoId,
        date,
        shippingAddress: shippingAddress.trim() || undefined,
        vehicleNo: vehicleNo.trim() || undefined,
        driverName: driverName.trim() || undefined,
        lines: draftLines
          .filter((l) => Number(l.qty) > 0)
          .map((l) => ({ salesOrderLineId: l.salesOrderLineId, qty: l.qty })),
      }),
    onSuccess: () => {
      toast.success(bi('Surat Jalan (DO) berhasil dibuat', 'Delivery Order (DO) created'));
      setCreateOpen(false);
      setSelectedSoId('');
      setDraftLines([]);
      setVehicleNo('');
      setDriverName('');
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal membuat Surat Jalan', 'Failed to create Delivery Order')),
  });

  const actionMutation = useMutation({
    mutationFn: async ({ doc, action }: { doc: DeliveryOrderItem; action: 'post' | 'cancel' | 'delete' }) => {
      if (action === 'delete') return apiDelete(`/delivery-orders/${doc.id}`);
      return apiPost(`/delivery-orders/${doc.id}/${action}`);
    },
    onSuccess: (_d, vars) => {
      const label = {
        post: bi('diposting (stok keluar & HPP dijurnal)', 'posted (stock deducted & COGS journaled)'),
        cancel: bi('dibatalkan', 'cancelled'),
        delete: bi('dihapus', 'deleted'),
      }[vars.action];
      toast.success(bi(`Surat Jalan ${vars.doc.number} berhasil ${label}`, `Delivery Order ${vars.doc.number} ${label}`));
      setConfirmAction(null);
      setViewing(null);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal memproses Surat Jalan', 'Failed to process Delivery Order')),
  });

  const columns: ColumnDef<DeliveryOrderItem>[] = [
    {
      accessorKey: 'number',
      header: bi('Nomor DO', 'DO Number'),
      cell: ({ row }) => <span className="font-mono text-xs font-semibold">{row.original.number}</span>,
    },
    {
      accessorKey: 'date',
      header: t('common.date'),
      cell: ({ row }) => formatDate(row.original.date),
    },
    {
      accessorKey: 'salesOrder.number',
      header: bi('Referensi SO', 'SO Reference'),
      cell: ({ row }) => <span className="font-mono text-xs">{row.original.salesOrder.number}</span>,
    },
    {
      accessorKey: 'warehouse.name',
      header: t('common.warehouse'),
      cell: ({ row }) => `${row.original.warehouse.code} — ${row.original.warehouse.name}`,
    },
    {
      id: 'courier',
      header: bi('Kendaraan / Sopir', 'Vehicle / Driver'),
      cell: ({ row }) => [row.original.vehicleNo, row.original.driverName].filter(Boolean).join(' · ') || '-',
    },
    {
      accessorKey: 'status',
      header: t('common.status'),
      cell: ({ row }) => <DocStatusBadge status={row.original.status} />,
    },
    {
      id: 'actions',
      header: t('common.actions'),
      meta: { align: 'right' },
      cell: ({ row }) => {
        const doc = row.original;
        return (
          <div className="flex items-center justify-end gap-1">
            <Button size="icon" variant="ghost" title={t('common.detail')} onClick={() => setViewing(doc)}>
              <Eye className="h-4 w-4" />
            </Button>
            <Link
              to={`/sales/deliveries/${doc.id}/print`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-fg-muted hover:bg-surface-hover hover:text-fg"
              title={bi('Cetak Surat Jalan', 'Print Delivery Order')}
            >
              <Printer className="h-4 w-4" />
            </Link>
            {doc.status === 'DRAFT' && (
              <PermissionGate permission="sales.deliver">
                <Button size="icon" variant="ghost" title={t('common.post')} onClick={() => setConfirmAction({ doc, action: 'post' })}>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                </Button>
                <Button size="icon" variant="ghost" title={t('common.delete')} onClick={() => setConfirmAction({ doc, action: 'delete' })}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </PermissionGate>
            )}
            {(doc.status === 'DRAFT' || doc.status === 'POSTED') && (
              <PermissionGate permission="sales.deliver">
                <Button size="icon" variant="ghost" title={t('common.cancel')} onClick={() => setConfirmAction({ doc, action: 'cancel' })}>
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
        title={t('sales.do.title')}
        description={t('sales.do.desc')}
        actions={
          <PermissionGate permission="sales.deliver">
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              {t('sales.do.add')}
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder={bi('Cari nomor Surat Jalan...', 'Search Delivery Order number...')}
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label={bi('Filter status', 'Filter status')} className="w-44" value={statusFilter} onChange={(e) => lp.setParam('status', e.target.value)}>
          <option value="">{bi('Semua Status', 'All Statuses')}</option>
          <option value="DRAFT">{t('status.DRAFT')}</option>
          <option value="POSTED">{t('status.POSTED')}</option>
          <option value="CANCELLED">{t('status.CANCELLED')}</option>
        </Select>
      </DataTableToolbar>

      <DataTable
        label={bi('Tabel Surat Jalan', 'Delivery orders table')}
        columns={columns}
        data={listQuery.data?.items ?? []}
        meta={listQuery.data?.meta}
        isLoading={listQuery.isLoading}
        onPageChange={lp.setPage}
        hasActiveFilter={lp.hasActiveFilter}
        onResetFilter={lp.resetAll}
        emptyTitle={bi('Belum ada Surat Jalan', 'No Delivery Orders yet')}
        emptyDescription={bi('Buat Surat Jalan dari Sales Order yang berstatus Dikonfirmasi.', 'Create a Delivery Order from a Confirmed Sales Order.')}
      />

      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title={bi('Buat Surat Jalan (DO)', 'Create Delivery Order (DO)')} size="lg">
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField id="do-so" label="Sales Order" required>
              <Select id="do-so" value={selectedSoId} onChange={(e) => handleSelectSo(e.target.value)}>
                <option value="">{bi('— Pilih SO Dikonfirmasi —', '— Select Confirmed SO —')}</option>
                {(shippableSosQuery.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.number} — {s.customer.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="do-date" label={bi('Tanggal Kirim', 'Delivery Date')} required>
              <Input id="do-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </FormField>
            <FormField id="do-veh" label={bi('No. Polisi Kendaraan', 'Vehicle Plate No.')}>
              <Input id="do-veh" placeholder="B 1234 XYZ" value={vehicleNo} onChange={(e) => setVehicleNo(e.target.value)} />
            </FormField>
            <FormField id="do-drv" label={bi('Nama Sopir', 'Driver Name')}>
              <Input id="do-drv" value={driverName} onChange={(e) => setDriverName(e.target.value)} />
            </FormField>
            <FormField id="do-addr" label={bi('Alamat Pengiriman', 'Shipping Address')} className="sm:col-span-2">
              <Input id="do-addr" value={shippingAddress} onChange={(e) => setShippingAddress(e.target.value)} />
            </FormField>
          </div>

          {draftLines.length > 0 && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-fg-muted">
                  <th className="py-1.5">{t('common.product')}</th>
                  <th className="py-1.5 text-right">{bi('Sisa SO', 'SO Remaining')}</th>
                  <th className="py-1.5 text-right w-32">{bi('Qty Kirim', 'Ship Qty')}</th>
                </tr>
              </thead>
              <tbody>
                {draftLines.map((line, i) => (
                  <tr key={line.salesOrderLineId} className="border-b border-border/60">
                    <td className="py-2">{line.label}</td>
                    <td className="py-2 text-right font-mono">{formatNumber(line.remaining)}</td>
                    <td className="py-2 text-right">
                      <Input
                        value={line.qty}
                        onChange={(e) =>
                          setDraftLines((prev) => prev.map((x, idx) => (idx === i ? { ...x, qty: e.target.value } : x)))
                        }
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              disabled={!selectedSoId || draftLines.every((l) => Number(l.qty) <= 0)}
              loading={createMutation.isPending}
              onClick={() => createMutation.mutate()}
            >
              {bi('Simpan Draft DO', 'Save DO Draft')}
            </Button>
          </div>
        </div>
      </ModalDialog>

      <ModalDialog open={Boolean(viewing)} onClose={() => setViewing(null)} title={viewing ? `${t('common.detail')} ${viewing.number}` : ''} size="lg">
        {viewing && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-md bg-surface-subtle p-3">
              <div>
                <p className="text-xs text-fg-muted">{bi('Referensi SO', 'SO Reference')}</p>
                <p className="font-mono font-medium">{viewing.salesOrder.number}</p>
              </div>
              <div>
                <p className="text-xs text-fg-muted">{bi('Gudang & Status', 'Warehouse & Status')}</p>
                <div className="flex items-center gap-2">
                  <span>{viewing.warehouse.name}</span>
                  <DocStatusBadge status={viewing.status} />
                </div>
              </div>
            </div>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border text-fg-muted">
                  <th className="py-2">{t('common.product')}</th>
                  <th className="py-2 text-right">{bi('Qty Kirim', 'Shipped Qty')}</th>
                  <th className="py-2 text-right">{bi('Sudah Difaktur', 'Invoiced Qty')}</th>
                </tr>
              </thead>
              <tbody>
                {viewing.lines.map((l) => (
                  <tr key={l.id} className="border-b border-border/60">
                    <td className="py-2">
                      <span className="font-mono">{l.product.sku}</span> — {l.product.name} ({l.uom.code})
                    </td>
                    <td className="py-2 text-right font-mono">{formatNumber(l.qty)}</td>
                    <td className="py-2 text-right font-mono">
                      {formatNumber(Number(l.invoicedBaseQty) / (Number(l.conversionFactor) || 1))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Link to={`/sales/deliveries/${viewing.id}/print`} className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline">
              <Printer className="h-4 w-4" />
              {bi('Cetak Surat Jalan A4', 'Print Delivery Order A4')}
            </Link>
          </div>
        )}
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => confirmAction && actionMutation.mutate(confirmAction)}
        loading={actionMutation.isPending}
        destructive={confirmAction?.action !== 'post'}
        confirmLabel={confirmAction ? { post: t('common.post'), cancel: t('common.cancel'), delete: t('common.delete') }[confirmAction.action] : t('common.yes')}
        title={
          confirmAction
            ? `${{ post: t('common.post'), cancel: t('common.cancel'), delete: t('common.delete') }[confirmAction.action]} ${confirmAction.doc.number}?`
            : ''
        }
        description={bi('Posting Surat Jalan akan mengurangi stok fisik, melepaskan reservasi, dan menjurnal HPP.', 'Posting Delivery Order will deduct physical stock, release reservation, and journal COGS.')}
      />
    </div>
  );
}
