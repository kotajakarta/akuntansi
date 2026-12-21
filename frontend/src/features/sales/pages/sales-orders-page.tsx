import { useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { CheckCircle2, Eye, Plus, Trash2, X } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { vmsg } from '@/lib/i18n/validation';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableToolbar, useListParams } from '@/components/data-table/data-table-toolbar';
import { PageHeader } from '@/components/layout/page-header';
import { DocStatusBadge } from '@/components/shared/doc-status-badge';
import { FormField, PermissionGate } from '@/components/shared/shared';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input, Select, Textarea } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { ApiError, apiDelete, apiGet, apiList, apiPost } from '@/lib/api-client';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import { sumLinesPreview } from '@/lib/line-calc';
import { TranslatedOption } from '@/components/shared/translated-text';

export interface SalesOrderLineView {
  id: string;
  productId: string;
  uomId: string;
  qty: string;
  baseQty: string;
  conversionFactor: string;
  shippedBaseQty: string;
  unitPrice: string;
  discountPercent: string;
  lineTotal: string;
  product: { id: string; sku: string; name: string };
  uom: { id: string; code: string; name: string };
}

export interface SalesOrderItem {
  id: string;
  number: string;
  date: string;
  status: string;
  paymentTermDays: number;
  subtotal: string;
  discountTotal: string;
  dppTotal: string;
  taxTotal: string;
  grandTotal: string;
  notes: string | null;
  customer: { id: string; code: string; name: string; address: string | null; paymentTermDays: number };
  warehouse: { id: string; code: string; name: string };
  lines: SalesOrderLineView[];
}

interface OptionItem {
  id: string;
  code: string;
  name: string;
}

interface ProductOption {
  id: string;
  sku: string;
  name: string;
  baseUomId: string;
  sellPrice: string;
}

interface TaxRateOption {
  id: string;
  name: string;
  ratePercent: string;
  dppNumerator: number;
  dppDenominator: number;
}

const soLineSchema = z.object({
  productId: z.string().min(1, vmsg('Produk wajib dipilih', 'Product is required')),
  uomId: z.string().min(1, vmsg('Satuan wajib dipilih', 'Unit is required')),
  qty: z.string().regex(/^\d{1,14}(\.\d{1,4})?$/, vmsg('Qty harus > 0', 'Qty must be > 0')),
  unitPrice: z.string().regex(/^(\d{1,15}(\.\d{1,4})?)?$/, vmsg('Harga harus ≥ 0', 'Price must be ≥ 0')).optional(),
  discountPercent: z.string().regex(/^(?:100(?:\.0{1,2})?|\d{1,2}(?:\.\d{1,2})?)?$/, vmsg('Diskon 0–100%', 'Discount 0–100%')).optional(),
  taxRateId: z.string().optional(),
});

const soSchema = z.object({
  customerId: z.string().min(1, vmsg('Customer wajib dipilih', 'Customer is required')),
  warehouseId: z.string().min(1, vmsg('Gudang wajib dipilih', 'Warehouse is required')),
  date: z.string().min(10, vmsg('Tanggal wajib diisi', 'Date is required')),
  paymentTermDays: z.coerce.number().int().min(0).max(365),
  notes: z.string().max(1000).optional(),
  lines: z.array(soLineSchema).min(1, vmsg('Minimal 1 baris produk', 'At least 1 product line')),
});

type SoForm = z.infer<typeof soSchema>;

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function SalesOrdersPage(): ReactNode {
  const { t, bi } = useT();
  const lp = useListParams({ sortOrder: 'desc' });
  const qc = useQueryClient();
  const statusFilter = lp.get('status');
  const customerFilter = lp.get('customerId');

  const [createOpen, setCreateOpen] = useState(false);
  const [viewing, setViewing] = useState<SalesOrderItem | null>(null);
  const [cancelTarget, setCancelTarget] = useState<SalesOrderItem | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [confirmAction, setConfirmAction] = useState<{
    doc: SalesOrderItem;
    action: 'confirm' | 'delete';
  } | null>(null);

  const listQuery = useQuery({
    queryKey: ['sales-orders', 'list', lp.page, lp.limit, lp.search, lp.sortOrder, statusFilter, customerFilter],
    queryFn: ({ signal }) =>
      apiList<SalesOrderItem>(
        '/sales-orders',
        {
          page: lp.page,
          limit: lp.limit,
          search: lp.search || undefined,
          sortOrder: lp.sortOrder,
          status: statusFilter || undefined,
          customerId: customerFilter || undefined,
        },
        signal,
      ),
  });

  const customersQuery = useQuery({
    queryKey: ['customers', 'options'],
    queryFn: () => apiList<OptionItem>('/customers', { limit: 100, isActive: true }),
    staleTime: 60_000,
  });

  const warehousesQuery = useQuery({
    queryKey: ['warehouses', 'options'],
    queryFn: () => apiList<OptionItem>('/warehouses', { limit: 100, isActive: true }),
    staleTime: 60_000,
  });

  const productsQuery = useQuery({
    queryKey: ['products', 'options-so'],
    queryFn: () => apiList<ProductOption>('/products', { limit: 100, isActive: true }),
    staleTime: 60_000,
  });

  const uomsQuery = useQuery({
    queryKey: ['uoms', 'options'],
    queryFn: () => apiList<OptionItem>('/uoms', { limit: 100 }),
    staleTime: 60_000,
  });

  const taxRatesQuery = useQuery({
    queryKey: ['tax-rates', 'options'],
    queryFn: () => apiList<TaxRateOption>('/tax-rates', { limit: 50, isActive: true }),
    staleTime: 60_000,
  });

  const form = useForm<SoForm>({
    resolver: zodResolver(soSchema) as never,
    defaultValues: {
      customerId: '',
      warehouseId: '',
      date: todayIso(),
      paymentTermDays: 30,
      notes: '',
      lines: [{ productId: '', uomId: '', qty: '1', unitPrice: '0', discountPercent: '0', taxRateId: '' }],
    },
  });

  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'lines' });
  const watchedLines = form.watch('lines');

  const taxRateMap = new Map((taxRatesQuery.data?.items ?? []).map((t) => [t.id, t]));
  const preview = sumLinesPreview(
    watchedLines.map((l) => {
      const tr = l.taxRateId ? taxRateMap.get(l.taxRateId) : undefined;
      return {
        qty: l.qty || '0',
        unitPrice: l.unitPrice || '0',
        discountPercent: l.discountPercent || '0',
        taxRatePercent: tr ? String(tr.ratePercent) : '0',
        dppNumerator: tr?.dppNumerator ?? 1,
        dppDenominator: tr?.dppDenominator ?? 1,
      };
    }),
  );

  const resolveLinePrice = async (idx: number, productId: string, uomId: string, qty: string): Promise<void> => {
    const customerId = form.getValues('customerId');
    if (!customerId || !productId || !uomId) return;
    try {
      const res = await apiGet<{ unitPrice: string }>('/pricing/resolve', {
        customerId,
        productId,
        uomId,
        qty: qty || '1',
      });
      if (res.data?.unitPrice) {
        form.setValue(`lines.${idx}.unitPrice`, res.data.unitPrice);
      }
    } catch {
      const prod = (productsQuery.data?.items ?? []).find((p) => p.id === productId);
      if (prod) form.setValue(`lines.${idx}.unitPrice`, prod.sellPrice);
    }
  };

  const handleProductChange = (idx: number, productId: string): void => {
    form.setValue(`lines.${idx}.productId`, productId);
    const prod = (productsQuery.data?.items ?? []).find((p) => p.id === productId);
    if (prod) {
      form.setValue(`lines.${idx}.uomId`, prod.baseUomId);
      form.setValue(`lines.${idx}.unitPrice`, prod.sellPrice);
      const firstTax = taxRatesQuery.data?.items?.[0];
      if (firstTax && !form.getValues(`lines.${idx}.taxRateId`)) {
        form.setValue(`lines.${idx}.taxRateId`, firstTax.id);
      }
      void resolveLinePrice(idx, productId, prod.baseUomId, form.getValues(`lines.${idx}.qty`));
    }
  };

  const invalidate = (): void => {
    void qc.invalidateQueries({ queryKey: ['sales-orders'] });
    void qc.invalidateQueries({ queryKey: ['inventory'] });
  };

  const createMutation = useMutation({
    mutationFn: (v: SoForm) =>
      apiPost<SalesOrderItem>('/sales-orders', {
        customerId: v.customerId,
        warehouseId: v.warehouseId,
        date: v.date,
        paymentTermDays: v.paymentTermDays,
        notes: v.notes?.trim() || undefined,
        lines: v.lines.map((l) => ({
          productId: l.productId,
          uomId: l.uomId,
          qty: l.qty,
          unitPrice: l.unitPrice?.trim() || undefined,
          discountPercent: l.discountPercent || '0',
          taxRateId: l.taxRateId || null,
        })),
      }),
    onSuccess: () => {
      toast.success(bi('Sales Order berhasil dibuat', 'Sales Order created'));
      setCreateOpen(false);
      form.reset({
        customerId: '',
        warehouseId: '',
        date: todayIso(),
        paymentTermDays: 30,
        notes: '',
        lines: [{ productId: '', uomId: '', qty: '1', unitPrice: '0', discountPercent: '0', taxRateId: '' }],
      });
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal membuat Sales Order', 'Failed to create Sales Order')),
  });

  const actionMutation = useMutation({
    mutationFn: async ({ doc, action }: { doc: SalesOrderItem; action: 'confirm' | 'delete' }) => {
      if (action === 'delete') return apiDelete(`/sales-orders/${doc.id}`);
      return apiPost(`/sales-orders/${doc.id}/confirm`);
    },
    onSuccess: (_d, vars) => {
      const label = vars.action === 'confirm' ? bi('dikonfirmasi (stok direservasi)', 'confirmed (stock reserved)') : bi('dihapus', 'deleted');
      toast.success(bi(`SO ${vars.doc.number} berhasil ${label}`, `SO ${vars.doc.number} ${label}`));
      setConfirmAction(null);
      setViewing(null);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal memproses SO', 'Failed to process SO')),
  });

  const cancelMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => apiPost(`/sales-orders/${id}/cancel`, { reason: reason.trim() }),
    onSuccess: () => {
      toast.success(bi('Sales Order dibatalkan', 'Sales Order cancelled'));
      setCancelTarget(null);
      setCancelReason('');
      setViewing(null);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal membatalkan SO', 'Failed to cancel SO')),
  });

  const columns: ColumnDef<SalesOrderItem>[] = [
    {
      accessorKey: 'number',
      header: bi('Nomor SO', 'SO Number'),
      cell: ({ row }) => <span className="font-mono text-xs font-semibold">{row.original.number}</span>,
    },
    {
      accessorKey: 'date',
      header: t('common.date'),
      cell: ({ row }) => formatDate(row.original.date),
    },
    {
      accessorKey: 'customer.name',
      header: t('common.customer'),
      cell: ({ row }) => (
        <div>
          <p className="font-medium text-fg">{row.original.customer.name}</p>
          <p className="text-xs text-fg-muted">{row.original.warehouse.code}</p>
        </div>
      ),
    },
    {
      accessorKey: 'grandTotal',
      header: t('common.grandTotal'),
      meta: { align: 'right' },
      cell: ({ row }) => <span className="font-mono font-medium">{formatCurrency(row.original.grandTotal)}</span>,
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
            {doc.status === 'DRAFT' && (
              <PermissionGate permission="sales.manage">
                <Button size="icon" variant="ghost" title={bi('Konfirmasi SO', 'Confirm SO')} onClick={() => setConfirmAction({ doc, action: 'confirm' })}>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                </Button>
                <Button size="icon" variant="ghost" title={t('common.delete')} onClick={() => setConfirmAction({ doc, action: 'delete' })}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </PermissionGate>
            )}
            {(doc.status === 'DRAFT' || doc.status === 'CONFIRMED') && (
              <PermissionGate permission="sales.manage">
                <Button size="icon" variant="ghost" title={t('common.cancel')} onClick={() => setCancelTarget(doc)}>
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
        title={t('sales.so.title')}
        description={t('sales.so.desc')}
        actions={
          <PermissionGate permission="sales.manage">
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              {t('sales.so.add')}
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder={bi('Cari nomor SO atau customer...', 'Search SO number or customer...')}
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label={bi('Filter status', 'Filter status')} className="w-44" value={statusFilter} onChange={(e) => lp.setParam('status', e.target.value)}>
          <option value="">{bi('Semua Status', 'All Statuses')}</option>
          <option value="DRAFT">{t('status.DRAFT')}</option>
          <option value="CONFIRMED">{t('status.CONFIRMED')}</option>
          <option value="PARTIALLY_SHIPPED">{t('status.PARTIALLY_SHIPPED')}</option>
          <option value="SHIPPED">{t('status.SHIPPED')}</option>
          <option value="CANCELLED">{t('status.CANCELLED')}</option>
        </Select>
        <Select aria-label={bi('Filter customer', 'Filter customer')} className="w-48" value={customerFilter} onChange={(e) => lp.setParam('customerId', e.target.value)}>
          <option value="">{bi('Semua Customer', 'All Customers')}</option>
          {(customersQuery.data?.items ?? []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.code} — {c.name}
            </option>
          ))}
        </Select>
      </DataTableToolbar>

      <DataTable
        label={bi('Tabel Sales Order', 'Sales orders table')}
        columns={columns}
        data={listQuery.data?.items ?? []}
        meta={listQuery.data?.meta}
        isLoading={listQuery.isLoading}
        onPageChange={lp.setPage}
        hasActiveFilter={lp.hasActiveFilter}
        onResetFilter={lp.resetAll}
        emptyTitle={bi('Belum ada Sales Order', 'No Sales Orders yet')}
        emptyDescription={bi('Buat pesanan penjualan baru untuk memulai proses pengiriman dan penagihan.', 'Create a new sales order to start delivery and invoicing.')}
      />

      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title={t('sales.so.add')} size="xl">
        <form onSubmit={form.handleSubmit((v) => createMutation.mutate(v))} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField id="so-customer" label={t('common.customer')} required error={form.formState.errors.customerId?.message}>
              <Select id="so-customer" {...form.register('customerId')}>
                <option value="">{bi('— Pilih Customer —', '— Select Customer —')}</option>
                {(customersQuery.data?.items ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="so-warehouse" label={bi('Gudang Sumber', 'Source Warehouse')} required error={form.formState.errors.warehouseId?.message}>
              <Select id="so-warehouse" {...form.register('warehouseId')}>
                <option value="">{bi('— Pilih Gudang —', '— Select Warehouse —')}</option>
                {(warehousesQuery.data?.items ?? []).map((w) => (
                  <TranslatedOption key={w.id} value={w.id} prefix={`${w.code} — `} text={w.name} />
                ))}
              </Select>
            </FormField>
            <FormField id="so-date" label={t('common.date')} required error={form.formState.errors.date?.message}>
              <Input id="so-date" type="date" {...form.register('date')} />
            </FormField>
            <FormField id="so-term" label={bi('Termin (Hari)', 'Payment Terms (Days)')}>
              <Input id="so-term" type="number" min={0} max={365} {...form.register('paymentTermDays')} />
            </FormField>
            <FormField id="so-notes" label={t('common.notes')} className="sm:col-span-2">
              <Input id="so-notes" {...form.register('notes')} />
            </FormField>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-fg">{bi('Baris Item', 'Line Items')}</span>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => append({ productId: '', uomId: '', qty: '1', unitPrice: '0', discountPercent: '0', taxRateId: '' })}
              >
                <Plus className="h-3.5 w-3.5" />
                {bi('Tambah Baris', 'Add Line')}
              </Button>
            </div>
            {fields.map((field, idx) => (
              <div key={field.id} className="grid grid-cols-12 gap-2 rounded-md border border-border p-2">
                <div className="col-span-4">
                  <Select
                    aria-label={t('common.product')}
                    value={form.watch(`lines.${idx}.productId`)}
                    onChange={(e) => handleProductChange(idx, e.target.value)}
                  >
                    <option value="">{bi('— Pilih Produk —', '— Select Product —')}</option>
                    {(productsQuery.data?.items ?? []).map((p) => (
                      <TranslatedOption key={p.id} value={p.id} prefix={`${p.sku} — `} text={p.name} />
                    ))}
                  </Select>
                </div>
                <div className="col-span-2">
                  <Select
                    aria-label={t('common.unit')}
                    value={form.watch(`lines.${idx}.uomId`)}
                    onChange={(e) => {
                      form.setValue(`lines.${idx}.uomId`, e.target.value);
                      void resolveLinePrice(idx, form.getValues(`lines.${idx}.productId`), e.target.value, form.getValues(`lines.${idx}.qty`));
                    }}
                  >
                    <option value="">{bi('— Satuan —', '— Unit —')}</option>
                    {(uomsQuery.data?.items ?? []).map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.code}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="col-span-1">
                  <Input placeholder="Qty" {...form.register(`lines.${idx}.qty`)} />
                </div>
                <div className="col-span-2">
                  <Input placeholder={bi('Harga', 'Price')} {...form.register(`lines.${idx}.unitPrice`)} />
                </div>
                <div className="col-span-1">
                  <Input placeholder="Disc%" {...form.register(`lines.${idx}.discountPercent`)} />
                </div>
                <div className="col-span-1">
                  <Select aria-label={t('common.tax')} {...form.register(`lines.${idx}.taxRateId`)}>
                    <option value="">0%</option>
                    {(taxRatesQuery.data?.items ?? []).map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="col-span-1 flex items-center justify-end">
                  <Button type="button" size="icon" variant="ghost" disabled={fields.length <= 1} onClick={() => remove(idx)}>
                    <Trash2 className="h-4 w-4 text-destructive" />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-col items-end gap-1 rounded-md bg-surface-subtle p-3 text-xs">
            <div className="flex w-64 justify-between">
              <span className="text-fg-muted">{t('common.subtotal')}</span>
              <span className="font-mono">{formatCurrency(preview.subtotal)}</span>
            </div>
            <div className="flex w-64 justify-between">
              <span className="text-fg-muted">{t('common.discount')}</span>
              <span className="font-mono">-{formatCurrency(preview.discount)}</span>
            </div>
            <div className="flex w-64 justify-between">
              <span className="text-fg-muted">{t('common.tax')}</span>
              <span className="font-mono">{formatCurrency(preview.tax)}</span>
            </div>
            <div className="flex w-64 justify-between border-t border-border pt-1 text-sm font-semibold">
              <span>{t('common.grandTotal')}</span>
              <span className="font-mono">{formatCurrency(preview.grandTotal)}</span>
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={createMutation.isPending}>
              {bi('Simpan Draft SO', 'Save SO Draft')}
            </Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog open={Boolean(viewing)} onClose={() => setViewing(null)} title={viewing ? `${t('common.detail')} ${viewing.number}` : ''} size="lg">
        {viewing && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-md bg-surface-subtle p-3">
              <div>
                <p className="text-xs text-fg-muted">{t('common.customer')}</p>
                <p className="font-medium">
                  {viewing.customer.code} — {viewing.customer.name}
                </p>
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
                  <th className="py-2 text-right">Qty</th>
                  <th className="py-2 text-right">{bi('Terkirim', 'Shipped')}</th>
                  <th className="py-2 text-right">{bi('Harga', 'Price')}</th>
                  <th className="py-2 text-right">{t('common.total')}</th>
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
                      {formatNumber(Number(l.shippedBaseQty) / (Number(l.conversionFactor) || 1))}
                    </td>
                    <td className="py-2 text-right font-mono">{formatCurrency(l.unitPrice)}</td>
                    <td className="py-2 text-right font-mono font-medium">{formatCurrency(l.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="text-right font-mono text-base font-semibold">{t('common.total')}: {formatCurrency(viewing.grandTotal)}</div>
          </div>
        )}
      </ModalDialog>

      <ModalDialog open={Boolean(cancelTarget)} onClose={() => setCancelTarget(null)} title={`${t('common.cancel')} ${cancelTarget?.number ?? ''}`} size="sm">
        <div className="space-y-4">
          <FormField id="so-cancel-reason" label={bi('Alasan Pembatalan', 'Cancellation Reason')} required>
            <Textarea id="so-cancel-reason" rows={3} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCancelTarget(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="destructive"
              disabled={!cancelReason.trim()}
              loading={cancelMutation.isPending}
              onClick={() => cancelTarget && cancelMutation.mutate({ id: cancelTarget.id, reason: cancelReason })}
            >
              {bi('Batalkan SO', 'Cancel SO')}
            </Button>
          </div>
        </div>
      </ModalDialog>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={() => confirmAction && actionMutation.mutate(confirmAction)}
        loading={actionMutation.isPending}
        destructive={confirmAction?.action === 'delete'}
        confirmLabel={confirmAction?.action === 'confirm' ? t('common.confirm') : t('common.delete')}
        title={confirmAction ? `${confirmAction.action === 'confirm' ? t('common.confirm') : t('common.delete')} ${confirmAction.doc.number}?` : ''}
        description={bi('Konfirmasi SO akan mereservasi stok gudang dan memvalidasi batas kredit customer.', 'Confirming SO will reserve warehouse stock and validate customer credit limit.')}
      />
    </div>
  );
}
