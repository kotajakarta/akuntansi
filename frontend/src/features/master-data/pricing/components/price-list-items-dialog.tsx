import type { ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { vmsg } from '@/lib/i18n/validation';
import { FormField, PermissionGate } from '@/components/shared/shared';
import { Button } from '@/components/ui/button';
import { Input, Select } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { ApiError, apiDelete, apiList, apiPost } from '@/lib/api-client';
import { formatCurrency, formatNumber } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import { TranslatedOption, TranslatedText } from '@/components/shared/translated-text';
import type { ProductItem } from '@/features/master-data/products/components/product-uoms-dialog';

type PriceListRow = {
  id: string;
  productId: string;
  uomId: string;
  minQty: string;
  price: string;
  product: { id: string; sku: string; name: string };
  uom: { id: string; code: string; name: string };
};

const upsertItemSchema = z.object({
  productId: z.string().min(1, vmsg('Produk wajib dipilih', 'Product is required')),
  uomId: z.string().min(1, vmsg('Satuan wajib dipilih', 'Unit is required')),
  minQty: z.string().regex(/^\d{1,14}(\.\d{1,4})?$/, vmsg('Qty harus > 0', 'Qty must be > 0')),
  price: z.string().regex(/^\d{1,15}(\.\d{1,4})?$/, vmsg('Harga harus ≥ 0', 'Price must be ≥ 0')),
});

type UpsertItemForm = z.infer<typeof upsertItemSchema>;

export function PriceListItemsDialog({
  priceList,
  onClose,
}: {
  priceList: { id: string; code: string; name: string } | null;
  onClose: () => void;
}): ReactNode {
  const { t, bi } = useT();
  const qc = useQueryClient();

  const itemsQuery = useQuery({
    queryKey: ['price-lists', priceList?.id, 'items'],
    queryFn: () => apiList<PriceListRow>(`/price-lists/${priceList!.id}/items`, { limit: 100 }),
    enabled: Boolean(priceList),
  });

  const productsQuery = useQuery({
    queryKey: ['products', 'options-for-pl'],
    queryFn: () => apiList<ProductItem>('/products', { limit: 100, isActive: true }),
    enabled: Boolean(priceList),
    staleTime: 60_000,
  });

  const form = useForm<UpsertItemForm>({
    resolver: zodResolver(upsertItemSchema),
    defaultValues: { productId: '', uomId: '', minQty: '1', price: '0' },
  });

  const selectedProductId = form.watch('productId');
  const selectedProduct = (productsQuery.data?.items ?? []).find((p) => p.id === selectedProductId);

  const upsertMutation = useMutation({
    mutationFn: (v: UpsertItemForm) => apiPost(`/price-lists/${priceList!.id}/items`, v),
    onSuccess: () => {
      toast.success(bi('Item daftar harga disimpan', 'Price list item saved'));
      form.reset({ productId: '', uomId: '', minQty: '1', price: '0' });
      void qc.invalidateQueries({ queryKey: ['price-lists', priceList?.id, 'items'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menyimpan item', 'Failed to save item')),
  });

  const deleteMutation = useMutation({
    mutationFn: (itemId: string) => apiDelete(`/price-lists/${priceList!.id}/items/${itemId}`),
    onSuccess: () => {
      toast.success(bi('Item dihapus', 'Item deleted'));
      void qc.invalidateQueries({ queryKey: ['price-lists', priceList?.id, 'items'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menghapus item', 'Failed to delete item')),
  });

  return (
    <ModalDialog
      open={Boolean(priceList)}
      onClose={onClose}
      title={`${bi('Item Daftar Harga', 'Price List Items')}: ${priceList?.name ?? ''}`}
      description={bi('Atur harga khusus berdasarkan produk, satuan, dan minimum kuantitas.', 'Configure custom prices by product, unit, and minimum quantity.')}
      size="xl"
    >
      <div className="space-y-5">
        <div className="table-wrapper max-h-72">
          <table className="text-left text-sm">
            <thead className="bg-surface-subtle text-xs text-fg-muted">
              <tr>
                <th className="border-b border-border px-3 py-2">{t('common.product')}</th>
                <th className="border-b border-border px-3 py-2">{t('common.unit')}</th>
                <th className="border-b border-border px-3 py-2 text-right">Min Qty</th>
                <th className="border-b border-border px-3 py-2 text-right">{t('common.price')}</th>
                <th className="border-b border-border px-3 py-2 text-right">{t('common.actions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {(itemsQuery.data?.items ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-xs text-fg-muted">
                    {bi('Belum ada item harga pada daftar harga ini.', 'No price items in this price list yet.')}
                  </td>
                </tr>
              ) : (
                (itemsQuery.data?.items ?? []).map((row) => (
                  <tr key={row.id}>
                    <td className="px-3 py-2">
                      <span className="font-mono text-xs text-fg-muted">{row.product.sku}</span> · <TranslatedText text={row.product.name} />
                    </td>
                    <td className="px-3 py-2">{row.uom.code}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatNumber(row.minQty)}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium">{formatCurrency(row.price)}</td>
                    <td className="px-3 py-2 text-right">
                      <PermissionGate permission="pricelists.manage">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => deleteMutation.mutate(row.id)}
                          aria-label={`${t('common.delete')} ${row.product.name}`}
                          className="h-7 w-7 text-destructive hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </PermissionGate>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <PermissionGate permission="pricelists.manage">
          <form
            onSubmit={form.handleSubmit((v) => upsertMutation.mutate(v))}
            className="space-y-3 rounded-md border border-border bg-surface-subtle/50 p-4"
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
              {bi('Tambah / Perbarui Harga Item', 'Add / Update Item Price')}
            </p>
            <div className="grid gap-3 sm:grid-cols-4">
              <FormField id="pli-prod" label={t('common.product')} required error={form.formState.errors.productId?.message}>
                <Select
                  id="pli-prod"
                  {...form.register('productId', {
                    onChange: () => form.setValue('uomId', ''),
                  })}
                >
                  <option value="">{bi('Pilih produk...', 'Select product...')}</option>
                  {(productsQuery.data?.items ?? []).map((p) => (
                    <TranslatedOption key={p.id} value={p.id} prefix={`${p.sku} — `} text={p.name} />
                  ))}
                </Select>
              </FormField>
              <FormField id="pli-uom" label={t('common.unit')} required error={form.formState.errors.uomId?.message}>
                <Select id="pli-uom" disabled={!selectedProduct} {...form.register('uomId')}>
                  <option value="">{bi('Pilih satuan...', 'Select unit...')}</option>
                  {(selectedProduct?.uoms ?? []).map((u) => (
                    <option key={u.uomId} value={u.uomId}>
                      {u.uom.code} (×{formatNumber(u.conversionFactor)})
                    </option>
                  ))}
                </Select>
              </FormField>
              <FormField id="pli-min" label="Min Qty" required error={form.formState.errors.minQty?.message}>
                <Input id="pli-min" inputMode="decimal" {...form.register('minQty')} />
              </FormField>
              <FormField id="pli-price" label={`${t('common.price')} (IDR)`} required error={form.formState.errors.price?.message}>
                <Input id="pli-price" inputMode="decimal" {...form.register('price')} />
              </FormField>
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" loading={upsertMutation.isPending}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                {bi('Simpan Item', 'Save Item')}
              </Button>
            </div>
          </form>
        </PermissionGate>
      </div>
    </ModalDialog>
  );
}
