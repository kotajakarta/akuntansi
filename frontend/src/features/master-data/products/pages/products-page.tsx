import { useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnDef } from '@tanstack/react-table';
import { Layers, Pencil, Plus, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { vmsg } from '@/lib/i18n/validation';
import { DataTable } from '@/components/data-table/data-table';
import { DataTableToolbar, useListParams } from '@/components/data-table/data-table-toolbar';
import { PageHeader } from '@/components/layout/page-header';
import { ActiveBadge, FormField, PermissionGate } from '@/components/shared/shared';
import { TranslateInputButton, TranslatedOption, TranslatedText } from '@/components/shared/translated-text';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { Badge } from '@/components/ui/primitives';
import { ApiError, apiDelete, apiList, apiPatch, apiPost } from '@/lib/api-client';
import { formatCurrency, formatNumber } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import type { CategoryItem } from '@/features/master-data/categories/pages/categories-page';
import type { UomItem } from '@/features/master-data/uoms/pages/uoms-page';
import { ProductUomsDialog, type ProductItem } from '../components/product-uoms-dialog';

const productSchema = z.object({
  sku: z.string().trim().min(1, vmsg('SKU wajib diisi', 'SKU is required')).max(50),
  barcode: z.string().max(50).optional(),
  name: z.string().trim().min(1, vmsg('Nama produk wajib diisi', 'Product name is required')).max(200),
  description: z.string().max(1000).optional(),
  categoryId: z.string().optional(),
  baseUomId: z.string().min(1, vmsg('Satuan dasar wajib dipilih', 'Base unit is required')),
  sellPrice: z.string().regex(/^\d{1,15}(\.\d{1,4})?$/, vmsg('Harga jual harus angka ≥ 0 (maks 4 desimal)', 'Selling price must be a number ≥ 0 (max 4 decimals)')),
  minStock: z.string().regex(/^\d{1,14}(\.\d{1,4})?$/, vmsg('Min stok harus angka ≥ 0 (maks 4 desimal)', 'Min stock must be a number ≥ 0 (max 4 decimals)')),
  taxable: z.boolean(),
  isActive: z.boolean(),
});

type ProductForm = z.infer<typeof productSchema>;

export default function ProductsPage(): ReactNode {
  const { t, bi } = useT();
  const lp = useListParams({ sortBy: 'sku', sortOrder: 'asc' });
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ProductItem | null>(null);
  const [uomsTarget, setUomsTarget] = useState<ProductItem | null>(null);
  const [deleting, setDeleting] = useState<ProductItem | null>(null);

  const categoryFilter = lp.get('categoryId');
  const isActiveFilter = lp.get('isActive');

  const listQuery = useQuery({
    queryKey: ['products', 'list', lp.page, lp.limit, lp.search, lp.sortBy, lp.sortOrder, categoryFilter, isActiveFilter],
    queryFn: ({ signal }) =>
      apiList<ProductItem>(
        '/products',
        {
          page: lp.page,
          limit: lp.limit,
          search: lp.search || undefined,
          sortBy: lp.sortBy || 'sku',
          sortOrder: lp.sortOrder,
          categoryId: categoryFilter || undefined,
          isActive: isActiveFilter === 'true' ? true : isActiveFilter === 'false' ? false : undefined,
        },
        signal,
      ),
  });

  const categoriesQuery = useQuery({
    queryKey: ['categories', 'options'],
    queryFn: () => apiList<CategoryItem>('/categories', { limit: 100, isActive: true }),
    staleTime: 60_000,
  });

  const uomsQuery = useQuery({
    queryKey: ['uoms', 'options'],
    queryFn: () => apiList<UomItem>('/uoms', { limit: 100 }),
    staleTime: 60_000,
  });

  const form = useForm<ProductForm>({
    resolver: zodResolver(productSchema),
    defaultValues: {
      sku: '',
      barcode: '',
      name: '',
      description: '',
      categoryId: '',
      baseUomId: '',
      sellPrice: '0',
      minStock: '0',
      taxable: true,
      isActive: true,
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (v: ProductForm) => {
      if (editing) {
        return apiPatch<ProductItem>(`/products/${editing.id}`, {
          sku: v.sku.trim(),
          barcode: v.barcode?.trim() ? v.barcode.trim() : null,
          name: v.name.trim(),
          description: v.description?.trim() ? v.description.trim() : null,
          categoryId: v.categoryId ? v.categoryId : null,
          sellPrice: v.sellPrice,
          minStock: v.minStock,
          taxable: v.taxable,
          isActive: v.isActive,
        });
      }
      return apiPost<ProductItem>('/products', {
        sku: v.sku.trim(),
        barcode: v.barcode?.trim() || undefined,
        name: v.name.trim(),
        description: v.description?.trim() || undefined,
        categoryId: v.categoryId || undefined,
        baseUomId: v.baseUomId,
        sellPrice: v.sellPrice,
        minStock: v.minStock,
        taxable: v.taxable,
        isActive: v.isActive,
      });
    },
    onSuccess: () => {
      toast.success(editing ? bi('Produk diperbarui', 'Product updated') : bi('Produk ditambahkan', 'Product added'));
      void qc.invalidateQueries({ queryKey: ['products'] });
      setModalOpen(false);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menyimpan produk', 'Failed to save product')),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => apiDelete(`/products/${id}`),
    onSuccess: () => {
      toast.success(bi('Produk dihapus', 'Product deleted'));
      void qc.invalidateQueries({ queryKey: ['products'] });
      setDeleting(null);
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menghapus produk', 'Failed to delete product')),
  });

  const openCreate = (): void => {
    setEditing(null);
    form.reset({
      sku: '',
      barcode: '',
      name: '',
      description: '',
      categoryId: '',
      baseUomId: uomsQuery.data?.items[0]?.id ?? '',
      sellPrice: '0',
      minStock: '0',
      taxable: true,
      isActive: true,
    });
    setModalOpen(true);
  };

  const openEdit = (item: ProductItem): void => {
    setEditing(item);
    form.reset({
      sku: item.sku,
      barcode: item.barcode ?? '',
      name: item.name,
      description: item.description ?? '',
      categoryId: item.categoryId ?? '',
      baseUomId: item.baseUomId,
      sellPrice: item.sellPrice,
      minStock: item.minStock,
      taxable: item.taxable,
      isActive: item.isActive,
    });
    setModalOpen(true);
  };

  const columns: ColumnDef<ProductItem, unknown>[] = [
    {
      accessorKey: 'sku',
      header: 'SKU',
      meta: { sortKey: 'sku' },
      cell: ({ row }) => (
        <div>
          <span className="font-mono text-xs font-medium text-fg">{row.original.sku}</span>
          {row.original.barcode ? <p className="font-mono text-[11px] text-fg-subtle">{row.original.barcode}</p> : null}
        </div>
      ),
    },
    {
      accessorKey: 'name',
      header: t('common.product'),
      meta: { sortKey: 'name' },
      cell: ({ row }) => (
        <div>
          <p className="font-medium text-fg">
            <TranslatedText text={row.original.name} />
          </p>
          <p className="text-xs text-fg-muted">
            {row.original.category?.name ? <TranslatedText text={row.original.category.name} /> : '-'}
          </p>
        </div>
      ),
    },
    {
      id: 'uom',
      header: t('common.unit'),
      cell: ({ row }) => (
        <div className="flex flex-wrap items-center gap-1">
          <Badge variant="neutral">{row.original.baseUom.code}</Badge>
          {row.original.uoms.length > 1 ? (
            <Badge variant="info">+{row.original.uoms.length - 1} alt</Badge>
          ) : null}
        </div>
      ),
    },
    {
      id: 'avgCost',
      header: t('inv.balances.avgCost'),
      meta: { align: 'right' },
      cell: ({ row }) => formatCurrency(row.original.avgCost),
    },
    {
      id: 'sellPrice',
      header: t('common.price'),
      meta: { align: 'right' },
      cell: ({ row }) => formatCurrency(row.original.sellPrice),
    },
    {
      id: 'minStock',
      header: 'Min',
      meta: { align: 'right' },
      cell: ({ row }) => formatNumber(row.original.minStock),
    },
    { id: 'status', header: t('common.status'), cell: ({ row }) => <ActiveBadge active={row.original.isActive} /> },
    {
      id: 'actions',
      header: '',
      meta: { align: 'right' },
      cell: ({ row }) => (
        <PermissionGate permission="products.manage">
          <div className="inline-flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setUomsTarget(row.original)}
              aria-label={`${bi('Atur satuan', 'Manage units for')} ${row.original.name}`}
              title={bi('Multi-Satuan', 'Multi-UOM')}
              className="h-8 w-8"
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => openEdit(row.original)}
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
          </div>
        </PermissionGate>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title={t('master.products.title')}
        description={t('master.products.desc')}
        actions={
          <PermissionGate permission="products.manage">
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" aria-hidden="true" />
              {t('master.products.add')}
            </Button>
          </PermissionGate>
        }
      />

      <DataTableToolbar
        searchValue={lp.search}
        onSearchChange={(v) => lp.setParam('search', v)}
        searchPlaceholder={t('master.products.search')}
        hasActiveFilter={lp.hasActiveFilter}
        onReset={lp.resetAll}
      >
        <Select aria-label={bi('Filter kategori', 'Category filter')} value={categoryFilter} onChange={(e) => lp.setParam('categoryId', e.target.value)} className="w-44">
          <option value="">{t('common.all')}</option>
          {(categoriesQuery.data?.items ?? []).map((c) => (
            <TranslatedOption key={c.id} value={c.id} text={c.name} />
          ))}
        </Select>
        <Select aria-label={bi('Filter status', 'Status filter')} value={isActiveFilter} onChange={(e) => lp.setParam('isActive', e.target.value)} className="w-36">
          <option value="">{t('common.allStatus')}</option>
          <option value="true">{t('common.active')}</option>
          <option value="false">{t('common.inactive')}</option>
        </Select>
      </DataTableToolbar>

      <DataTable
        columns={columns}
        data={listQuery.data?.items ?? []}
        label={bi('Daftar Produk', 'Products list')}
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
        emptyTitle={bi('Belum ada produk', 'No products yet')}
        emptyDescription={bi('Tambahkan produk pertama untuk mulai mengelola persediaan dan transaksi.', 'Add your first product to start managing inventory and transactions.')}
      />

      <ModalDialog
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? `${bi('Edit Produk', 'Edit Product')}: ${editing.sku}` : t('master.products.add')}
        description={bi('HPP dihitung otomatis oleh sistem dari penerimaan barang (GRN).', 'COGS is automatically calculated from Goods Receipts (GRN).')}
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>{t('common.cancel')}</Button>
            <Button type="submit" form="product-form" loading={saveMutation.isPending}>{t('common.save')}</Button>
          </>
        }
      >
        <form id="product-form" onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="prod-sku" label="SKU" required error={form.formState.errors.sku?.message}>
              <Input id="prod-sku" placeholder="PRD-001" {...form.register('sku')} />
            </FormField>
            <FormField id="prod-barcode" label={bi('Barcode (opsional)', 'Barcode (optional)')} error={form.formState.errors.barcode?.message}>
              <Input id="prod-barcode" placeholder="899..." {...form.register('barcode')} />
            </FormField>
          </div>
          <FormField id="prod-name" label={t('common.name')} required error={form.formState.errors.name?.message}>
            <div className="flex items-center gap-2">
              <Input id="prod-name" placeholder={bi('Kertas HVS A4 80gsm', 'HVS Paper A4 80gsm')} {...form.register('name')} />
              <TranslateInputButton
                value={form.watch('name')}
                onTranslated={(val) => form.setValue('name', val, { shouldDirty: true })}
              />
            </div>
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="prod-cat" label={t('nav.categories')}>
              <Select id="prod-cat" {...form.register('categoryId')}>
                <option value="">{bi('— Tanpa Kategori —', '— No Category —')}</option>
                {(categoriesQuery.data?.items ?? []).map((c) => (
                  <TranslatedOption key={c.id} value={c.id} prefix={`${c.code} — `} text={c.name} />
                ))}
              </Select>
            </FormField>
            <FormField
              id="prod-uom"
              label={bi('Satuan Dasar', 'Base Unit')}
              required
              error={form.formState.errors.baseUomId?.message}
              hint={editing ? bi('Satuan dasar tidak dapat diubah.', 'Base unit cannot be changed.') : bi('Satuan terkecil untuk kartu stok.', 'Smallest unit for stock ledger.')}
            >
              <Select id="prod-uom" disabled={Boolean(editing)} {...form.register('baseUomId')}>
                <option value="">{bi('Pilih satuan...', 'Select unit...')}</option>
                {(uomsQuery.data?.items ?? []).map((u) => (
                  <TranslatedOption key={u.id} value={u.id} prefix={`${u.code} — `} text={u.name} />
                ))}
              </Select>
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="prod-sell" label={bi('Harga Jual Dasar (IDR)', 'Base Selling Price (IDR)')} required error={form.formState.errors.sellPrice?.message}>
              <Input id="prod-sell" inputMode="decimal" {...form.register('sellPrice')} />
            </FormField>
            <FormField id="prod-min" label={bi('Minimum Stok (Reorder Point)', 'Minimum Stock (Reorder Point)')} required error={form.formState.errors.minStock?.message}>
              <Input id="prod-min" inputMode="decimal" {...form.register('minStock')} />
            </FormField>
          </div>
          <FormField id="prod-desc" label={t('common.description')}>
            <div className="space-y-1.5">
              <Textarea id="prod-desc" placeholder={bi('Catatan spesifikasi produk...', 'Product specification notes...')} {...form.register('description')} />
              <div className="flex justify-end">
                <TranslateInputButton
                  value={form.watch('description')}
                  onTranslated={(val) => form.setValue('description', val, { shouldDirty: true })}
                />
              </div>
            </div>
          </FormField>
          <div className="flex flex-wrap gap-6 text-sm">
            <label className="flex items-center gap-2">
              <Checkbox {...form.register('taxable')} />
              {bi('Kena PPN', 'Taxable (VAT)')}
            </label>
            <label className="flex items-center gap-2">
              <Checkbox {...form.register('isActive')} />
              {t('common.active')}
            </label>
          </div>
        </form>
      </ModalDialog>

      <ProductUomsDialog
        product={uomsTarget}
        allUoms={uomsQuery.data?.items ?? []}
        onClose={() => setUomsTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && deleteMutation.mutate(deleting.id)}
        title={bi('Hapus Produk?', 'Delete Product?')}
        description={bi(
          bi(`Produk "${deleting?.name ?? ''}" hanya dapat dihapus jika seluruh saldo stoknya nol.`, `Product "${deleting?.name ?? ''}" can only be deleted if all its stock balances are zero.`),
          `Product "${deleting?.name ?? ''}" can only be deleted if all stock balances are zero.`,
        )}
        loading={deleteMutation.isPending}
      />
    </div>
  );
}
