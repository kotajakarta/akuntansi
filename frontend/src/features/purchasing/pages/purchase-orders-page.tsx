import { useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Check, Eye, Plus, Printer, Send, Trash2, X, XCircle } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { Link } from 'react-router-dom';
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
import { ApiError, apiDelete, apiList, apiPost } from '@/lib/api-client';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import { sumLinesPreview } from '@/lib/line-calc';
import { TranslatedOption } from '@/components/shared/translated-text';

export interface PurchaseOrderLineView {
  id: string;
  productId: string;
  uomId: string;
  qty: string;
  baseQty: string;
  conversionFactor: string;
  receivedBaseQty: string;
  unitPrice: string;
  discountPercent: string;
  discountAmount: string;
  taxRatePercent: string;
  taxAmount: string;
  lineTotal: string;
  product: { id: string; sku: string; name: string };
  uom: { id: string; code: string; name: string };
}

export interface PurchaseOrderItem {
  id: string;
  number: string;
  date: string;
  expectedDate: string | null;
  status: string;
  paymentTermDays: number;
  subtotal: string;
  discountTotal: string;
  dppTotal: string;
  taxTotal: string;
  grandTotal: string;
  notes: string | null;
  supplier: { id: string; code: string; name: string; isPkp: boolean };
  warehouse: { id: string; code: string; name: string };
  lines: PurchaseOrderLineView[];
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

const poLineSchema = z.object({
  productId: z.string().min(1, vmsg('Produk wajib dipilih', 'Product is required')),
  uomId: z.string().min(1, vmsg('Satuan wajib dipilih', 'Unit is required')),
  qty: z.string().regex(/^\d{1,14}(\.\d{1,4})?$/, vmsg('Qty harus > 0', 'Qty must be > 0')),
  unitPrice: z.string().regex(/^\d{1,15}(\.\d{1,4})?$/, vmsg('Harga harus ≥ 0', 'Price must be ≥ 0')),
  discountPercent: z.string().regex(/^(?:100(?:\.0{1,2})?|\d{1,2}(?:\.\d{1,2})?)?$/, vmsg('Diskon 0–100%', 'Discount 0–100%')).optional(),
  taxRateId: z.string().optional(),
});

const poSchema = z.object({
  supplierId: z.string().min(1, vmsg('Supplier wajib dipilih', 'Supplier is required')),
  warehouseId: z.string().min(1, vmsg('Gudang wajib dipilih', 'Warehouse is required')),
  date: z.string().min(10, vmsg('Tanggal wajib diisi', 'Date is required')),
  expectedDate: z.string().optional(),
  paymentTermDays: z.coerce.number().int().min(0).max(365),
  notes: z.string().max(1000).optional(),
  lines: z.array(poLineSchema).min(1, vmsg('Minimal 1 baris produk', 'At least 1 product line')),
});

type PoForm = z.infer<typeof poSchema>;

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function PurchaseOrdersPage(): ReactNode {
  const { t, bi } = useT();
  const lp = useListParams({ sortOrder: 'desc' });
  const qc = useQueryClient();
  const statusFilter = lp.get('status');
  const supplierFilter = lp.get('supplierId');

  const [createOpen, setCreateOpen] = useState(false);
  const [viewing, setViewing] = useState<PurchaseOrderItem | null>(null);
  const [reasonModal, setReasonModal] = useState<{ doc: PurchaseOrderItem; type: 'reject' | 'cancel' } | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [confirmAction, setConfirmAction] = useState<{
    doc: PurchaseOrderItem;
    action: 'submit' | 'approve' | 'delete';
  } | null>(null);

  const listQuery = useQuery({
    queryKey: ['purchase-orders', 'list', lp.page, lp.limit, lp.search, lp.sortOrder, statusFilter, supplierFilter],
    queryFn: ({ signal }) =>
      apiList<PurchaseOrderItem>(
        '/purchase-orders',
        {
          page: lp.page,
          limit: lp.limit,
          search: lp.search || undefined,
          sortOrder: lp.sortOrder,
          status: statusFilter || undefined,
          supplierId: supplierFilter || undefined,
        },
        signal,
      ),
  });

  const suppliersQuery = useQuery({
    queryKey: ['suppliers', 'options'],
    queryFn: () => apiList<OptionItem>('/suppliers', { limit: 100, isActive: true }),
    staleTime: 60_000,
  });

  const warehousesQuery = useQuery({
    queryKey: ['warehouses', 'options'],
    queryFn: () => apiList<OptionItem>('/warehouses', { limit: 100, isActive: true }),
    staleTime: 60_000,
  });

  const productsQuery = useQuery({
    queryKey: ['products', 'options-po'],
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

  const form = useForm<PoForm>({
    resolver: zodResolver(poSchema) as never,
    defaultValues: {
      supplierId: '',
      warehouseId: '',
      date: todayIso(),
      expectedDate: '',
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

  const invalidate = (): void => {
    void qc.invalidateQueries({ queryKey: ['purchase-orders'] });
  };

  const createMutation = useMutation({
    mutationFn: (v: PoForm) =>
      apiPost<PurchaseOrderItem>('/purchase-orders', {
        supplierId: v.supplierId,
        warehouseId: v.warehouseId,
        date: v.date,
        expectedDate: v.expectedDate || undefined,
        paymentTermDays: v.paymentTermDays,
        notes: v.notes?.trim() || undefined,
        lines: v.lines.map((l) => ({
          productId: l.productId,
          uomId: l.uomId,
          qty: l.qty,
          unitPrice: l.unitPrice,
          discountPercent: l.discountPercent || '0',
          taxRateId: l.taxRateId || null,
        })),
      }),
    onSuccess: () => {
      toast.success(bi('Purchase Order berhasil dibuat', 'Purchase Order created'));
      setCreateOpen(false);
      form.reset({
        supplierId: '',
        warehouseId: '',
        date: todayIso(),
        expectedDate: '',
        paymentTermDays: 30,
        notes: '',
        lines: [{ productId: '', uomId: '', qty: '1', unitPrice: '0', discountPercent: '0', taxRateId: '' }],
      });
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal membuat Purchase Order', 'Failed to create Purchase Order')),
  });

  const actionMutation = useMutation({
    mutationFn: async ({ doc, action }: { doc: PurchaseOrderItem; action: 'submit' | 'approve' | 'delete' }) => {
      if (action === 'delete') return apiDelete(`/purchase-orders/${doc.id}`);
      return apiPost(`/purchase-orders/${doc.id}/${action}`);
    },
    onSuccess: (_d, vars) => {
      const label = {
        submit: bi('diajukan', 'submitted'),
        approve: bi('disetujui', 'approved'),
        delete: bi('dihapus', 'deleted'),
      }[vars.action];
      toast.success(bi(`PO ${vars.doc.number} berhasil ${label}`, `PO ${vars.doc.number} ${label}`));
      setConfirmAction(null);
      setViewing(null);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal memproses PO', 'Failed to process PO')),
  });

  const reasonMutation = useMutation({
    mutationFn: ({ doc, type, reason }: { doc: PurchaseOrderItem; type: 'reject' | 'cancel'; reason: string }) =>
      apiPost(`/purchase-orders/${doc.id}/${type}`, { reason: reason.trim() }),
    onSuccess: (_d, vars) => {
      const label = vars.type === 'reject' ? bi('ditolak', 'rejected') : bi('dibatalkan', 'cancelled');
      toast.success(bi(`PO ${vars.doc.number} berhasil ${label}`, `PO ${vars.doc.number} ${label}`));
      setReasonModal(null);
      setReasonText('');
      setViewing(null);
      invalidate();
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal memproses PO', 'Failed to process PO')),
  });

  const handleProductChange = (idx: number, productId: string): void => {
    form.setValue(`lines.${idx}.productId`, productId);
    const prod = (productsQuery.data?.items ?? []).find((p) => p.id === productId);
    if (prod) {
      form.setValue(`lines.${idx}.uomId`, prod.baseUomId);
      const firstTax = taxRatesQuery.data?.items?.[0];
      if (firstTax && !form.getValues(`lines.${idx}.taxRateId`)) {
        form.setValue(`lines.${idx}.taxRateId`, firstTax.id);
      }
    }
  };

  const columns: ColumnDef<PurchaseOrderItem>[] = [
    {
      accessorKey: 'number',
      header: bi('Nomor PO', 'PO Number'),
      cell: ({ row }) => <span className="font-mono text-xs font-semibold">{row.original.number}</span>,
    },
    {
      accessorKey: 'date',
      header: t('common.date'),
      cell: ({ row }) => formatDate(row.original.date),
    },
    {
      accessorKey: 'supplier.name',
      header: t('common.supplier'),
      cell: ({ row }) => (
        <div>
          <p className="font-medium text-fg">{row.original.supplier.name}</p>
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
            <Link
              to={`/purchasing/orders/${doc.id}/print`}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-fg-muted hover:bg-surface-hover hover:text-fg"
              title={bi('Cetak PDF', 'Print PDF')}
            >
              <Printer className="h-4 w-4" />
            </Link>
            {doc.status === 'DRAFT' && (
              <PermissionGate permission="purchasing.manage">
                <Button size="icon" variant="ghost" title={t('common.submit')} onClick={() => setConfirmAction({ doc, action: 'submit' })}>
                  <Send className="h-4 w-4 text-primary" />
                </Button>
                <Button size="icon" variant="ghost" title={t('common.delete')} onClick={() => setConfirmAction({ doc, action: 'delete' })}>
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </PermissionGate>
            )}
            {doc.status === 'SUBMITTED' && (
              <PermissionGate permission="purchasing.approve">
                <Button size="icon" variant="ghost" title={t('common.approve')} onClick={() => setConfirmAction({ doc, action: 'approve' })}>
                  <Check className="h-4 w-4 text-emerald-600" />
                </Button>
                <Button size="icon" variant="ghost" title={t('common.reject')} onClick={() => setReasonModal({ doc, type: 'reject' })}>
                  <XCircle className="h-4 w-4 text-destructive" />
                </Button>
              </PermissionGate>
            )}
            {(doc.status === 'DRAFT' || doc.status === 'SUBMITTED' || doc.status === 'APPROVED') && (
              <PermissionGate permission="purchasing.manage">
                <Button size="icon" variant="ghost" title={t('common.cancel')} onClick={() => setReasonModal({ doc, type: 'cancel' })}>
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
        title={t('purch.po.title')}
        description={t('purch.po.desc')}
        actions={
          <PermissionGate permission="purchasing.manage">
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              {t('purch.po.add')}
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder={bi('Cari nomor PO atau supplier...', 'Search PO number or supplier...')}
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label={bi('Filter status', 'Filter status')} className="w-44" value={statusFilter} onChange={(e) => lp.setParam('status', e.target.value)}>
          <option value="">{bi('Semua Status', 'All Statuses')}</option>
          <option value="DRAFT">{t('status.DRAFT')}</option>
          <option value="SUBMITTED">{t('status.SUBMITTED')}</option>
          <option value="APPROVED">{t('status.APPROVED')}</option>
          <option value="PARTIALLY_RECEIVED">{t('status.PARTIALLY_RECEIVED')}</option>
          <option value="RECEIVED">{t('status.RECEIVED')}</option>
          <option value="CANCELLED">{t('status.CANCELLED')}</option>
        </Select>
        <Select aria-label={bi('Filter supplier', 'Filter supplier')} className="w-48" value={supplierFilter} onChange={(e) => lp.setParam('supplierId', e.target.value)}>
          <option value="">{bi('Semua Supplier', 'All Suppliers')}</option>
          {(suppliersQuery.data?.items ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.code} — {s.name}
            </option>
          ))}
        </Select>
      </DataTableToolbar>

      <DataTable
        label={bi('Tabel Purchase Order', 'Purchase orders table')}
        columns={columns}
        data={listQuery.data?.items ?? []}
        meta={listQuery.data?.meta}
        isLoading={listQuery.isLoading}
        onPageChange={lp.setPage}
        hasActiveFilter={lp.hasActiveFilter}
        onResetFilter={lp.resetAll}
        emptyTitle={bi('Belum ada Purchase Order', 'No Purchase Orders yet')}
        emptyDescription={bi('Buat PO baru untuk memulai pengadaan barang dari supplier.', 'Create a new PO to start purchasing from suppliers.')}
      />

      {/* Modal Buat PO */}
      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title={t('purch.po.add')} size="xl">
        <form onSubmit={form.handleSubmit((v) => createMutation.mutate(v))} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3">
            <FormField id="po-supplier" label={t('common.supplier')} required error={form.formState.errors.supplierId?.message}>
              <Select id="po-supplier" {...form.register('supplierId')}>
                <option value="">{bi('— Pilih Supplier —', '— Select Supplier —')}</option>
                {(suppliersQuery.data?.items ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} — {s.name}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="po-warehouse" label={bi('Gudang Tujuan', 'Destination Warehouse')} required error={form.formState.errors.warehouseId?.message}>
              <Select id="po-warehouse" {...form.register('warehouseId')}>
                <option value="">{bi('— Pilih Gudang —', '— Select Warehouse —')}</option>
                {(warehousesQuery.data?.items ?? []).map((w) => (
                  <TranslatedOption key={w.id} value={w.id} prefix={`${w.code} — `} text={w.name} />
                ))}
              </Select>
            </FormField>
            <FormField id="po-date" label={t('common.date')} required error={form.formState.errors.date?.message}>
              <Input id="po-date" type="date" {...form.register('date')} />
            </FormField>
            <FormField id="po-expected" label={bi('Estimasi Tiba', 'Expected Arrival')}>
              <Input id="po-expected" type="date" {...form.register('expectedDate')} />
            </FormField>
            <FormField id="po-term" label={bi('Termin (Hari)', 'Payment Terms (Days)')} error={form.formState.errors.paymentTermDays?.message}>
              <Input id="po-term" type="number" min={0} max={365} {...form.register('paymentTermDays')} />
            </FormField>
            <FormField id="po-notes" label={t('common.notes')}>
              <Input id="po-notes" {...form.register('notes')} />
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
                  <Select aria-label={t('common.unit')} {...form.register(`lines.${idx}.uomId`)}>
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
              {bi('Simpan Draft PO', 'Save PO Draft')}
            </Button>
          </div>
        </form>
      </ModalDialog>

      {/* Modal Detail PO */}
      <ModalDialog open={Boolean(viewing)} onClose={() => setViewing(null)} title={viewing ? `${t('common.detail')} ${viewing.number}` : ''} size="lg">
        {viewing && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-md bg-surface-subtle p-3">
              <div>
                <p className="text-xs text-fg-muted">{t('common.supplier')}</p>
                <p className="font-medium">
                  {viewing.supplier.code} — {viewing.supplier.name}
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
                  <th className="py-2 text-right">{bi('Diterima', 'Received')}</th>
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
                      {formatNumber(Number(l.receivedBaseQty) / (Number(l.conversionFactor) || 1))}
                    </td>
                    <td className="py-2 text-right font-mono">{formatCurrency(l.unitPrice)}</td>
                    <td className="py-2 text-right font-mono font-medium">{formatCurrency(l.lineTotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-between items-center pt-2">
              <Link
                to={`/purchasing/orders/${viewing.id}/print`}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-primary hover:underline"
              >
                <Printer className="h-4 w-4" />
                {bi('Buka Halaman Cetak PDF', 'Open PDF Print View')}
              </Link>
              <span className="font-mono text-base font-semibold">{t('common.total')}: {formatCurrency(viewing.grandTotal)}</span>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Modal Alasan Tolak / Batal */}
      <ModalDialog
        open={Boolean(reasonModal)}
        onClose={() => setReasonModal(null)}
        title={reasonModal ? `${reasonModal.type === 'reject' ? t('common.reject') : t('common.cancel')} ${reasonModal.doc.number}` : ''}
        size="sm"
      >
        <div className="space-y-4">
          <FormField id="po-reason" label={t('common.reason')} required={reasonModal?.type === 'cancel'}>
            <Textarea id="po-reason" rows={3} value={reasonText} onChange={(e) => setReasonText(e.target.value)} />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReasonModal(null)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="destructive"
              loading={reasonMutation.isPending}
              disabled={reasonModal?.type === 'cancel' && !reasonText.trim()}
              onClick={() => reasonModal && reasonMutation.mutate({ doc: reasonModal.doc, type: reasonModal.type, reason: reasonText })}
            >
              {t('common.confirm')}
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
        confirmLabel={confirmAction ? { submit: t('common.submit'), approve: t('common.approve'), delete: t('common.delete') }[confirmAction.action] : t('common.yes')}
        title={
          confirmAction
            ? `${{ submit: t('common.submit'), approve: t('common.approve'), delete: t('common.delete') }[confirmAction.action]} ${confirmAction.doc.number}?`
            : ''
        }
        description={bi('Status Purchase Order akan diperbarui sesuai tindakan yang dipilih.', 'Purchase Order status will be updated according to the selected action.')}
      />
    </div>
  );
}
