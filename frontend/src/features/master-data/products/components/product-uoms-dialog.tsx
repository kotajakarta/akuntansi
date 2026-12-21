import { useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { vmsg } from '@/lib/i18n/validation';
import { FormField } from '@/components/shared/shared';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Select } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { Badge } from '@/components/ui/primitives';
import { ApiError, apiDelete, apiPatch, apiPost } from '@/lib/api-client';
import { formatNumber } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import type { UomItem } from '@/features/master-data/uoms/pages/uoms-page';
import { TranslatedOption } from '@/components/shared/translated-text';

export type ProductUomRow = {
  id: string;
  uomId: string;
  conversionFactor: string;
  barcode: string | null;
  isDefaultPurchase: boolean;
  isDefaultSales: boolean;
  uom: { id: string; code: string; name: string };
};

export type ProductItem = {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  description: string | null;
  categoryId: string | null;
  category: { id: string; code: string; name: string } | null;
  baseUomId: string;
  baseUom: { id: string; code: string; name: string };
  avgCost: string;
  sellPrice: string;
  minStock: string;
  taxable: boolean;
  isActive: boolean;
  uoms: ProductUomRow[];
};

const addUomSchema = z.object({
  uomId: z.string().min(1, vmsg('Satuan wajib dipilih', 'Unit is required')),
  conversionFactor: z.string().regex(/^\d{1,14}(\.\d{1,4})?$/, vmsg('Angka > 0 (maks 4 desimal)', 'Number > 0 (max 4 decimals)')),
  barcode: z.string().max(50).optional(),
  isDefaultPurchase: z.boolean(),
  isDefaultSales: z.boolean(),
});

type AddUomForm = z.infer<typeof addUomSchema>;

export function ProductUomsDialog({
  product,
  allUoms,
  onClose,
}: {
  product: ProductItem | null;
  allUoms: UomItem[];
  onClose: () => void;
}): ReactNode {
  const { t, bi } = useT();
  const qc = useQueryClient();
  const [current, setCurrent] = useState<ProductItem | null>(product);
  const activeProduct = current && product && current.id === product.id ? current : product;

  const form = useForm<AddUomForm>({
    resolver: zodResolver(addUomSchema),
    defaultValues: { uomId: '', conversionFactor: '12', barcode: '', isDefaultPurchase: false, isDefaultSales: false },
  });

  const addMutation = useMutation({
    mutationFn: async (v: AddUomForm) =>
      (
        await apiPost<ProductItem>(`/products/${activeProduct!.id}/uoms`, {
          uomId: v.uomId,
          conversionFactor: v.conversionFactor,
          barcode: v.barcode?.trim() || undefined,
          isDefaultPurchase: v.isDefaultPurchase,
          isDefaultSales: v.isDefaultSales,
        })
      ).data,
    onSuccess: (updated) => {
      setCurrent(updated);
      toast.success(bi('Satuan alternatif ditambahkan', 'Alternative unit added'));
      form.reset({ uomId: '', conversionFactor: '12', barcode: '', isDefaultPurchase: false, isDefaultSales: false });
      void qc.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menambah satuan', 'Failed to add unit')),
  });

  const toggleDefaultMutation = useMutation({
    mutationFn: async ({ uomId, field }: { uomId: string; field: 'isDefaultPurchase' | 'isDefaultSales' }) =>
      (await apiPatch<ProductItem>(`/products/${activeProduct!.id}/uoms/${uomId}`, { [field]: true })).data,
    onSuccess: (updated) => {
      setCurrent(updated);
      toast.success(bi('Satuan default diperbarui', 'Default unit updated'));
      void qc.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal memperbarui satuan', 'Failed to update unit')),
  });

  const removeMutation = useMutation({
    mutationFn: async (uomId: string) =>
      (await apiDelete<ProductItem>(`/products/${activeProduct!.id}/uoms/${uomId}`)).data,
    onSuccess: (updated) => {
      setCurrent(updated);
      toast.success(bi('Satuan alternatif dihapus', 'Alternative unit removed'));
      void qc.invalidateQueries({ queryKey: ['products'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Satuan sudah dipakai transaksi/daftar harga', 'Unit is already used in transactions/price lists')),
  });

  const usedIds = new Set((activeProduct?.uoms ?? []).map((u) => u.uomId));
  const availableUoms = allUoms.filter((u) => !usedIds.has(u.id));

  return (
    <ModalDialog
      open={Boolean(activeProduct)}
      onClose={() => {
        setCurrent(null);
        onClose();
      }}
      title={`${bi('Multi-Satuan', 'Multi-UOM')}: ${activeProduct?.name ?? ''}`}
      description={bi(
        bi(`Satuan dasar: ${activeProduct?.baseUom.code ?? '-'}. Faktor konversi bersifat tetap setelah dibuat.`, `Base unit: ${activeProduct?.baseUom.code ?? '-'}. Conversion factor is immutable once created.`),
        `Base unit: ${activeProduct?.baseUom.code ?? '-'}. Conversion factor is fixed once created.`,
      )}
      size="lg"
    >
      {activeProduct ? (
        <div className="space-y-5">
          <div className="table-wrapper">
            <table className="text-left text-sm">
              <thead className="bg-surface-subtle text-xs text-fg-muted">
                <tr>
                  <th className="border-b border-border px-3 py-2">{t('common.unit')}</th>
                  <th className="border-b border-border px-3 py-2 text-right">{bi('Konversi', 'Conversion')}</th>
                  <th className="border-b border-border px-3 py-2">Barcode</th>
                  <th className="border-b border-border px-3 py-2">Default</th>
                  <th className="border-b border-border px-3 py-2 text-right">{t('common.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {activeProduct.uoms.map((row) => {
                  const isBase = row.uomId === activeProduct.baseUomId;
                  return (
                    <tr key={row.id}>
                      <td className="px-3 py-2 font-medium">
                        {row.uom.code}{' '}
                        {isBase ? <Badge variant="info">{bi('Dasar', 'Base')}</Badge> : null}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        1 {row.uom.code} = {formatNumber(row.conversionFactor)} {activeProduct.baseUom.code}
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-fg-muted">{row.barcode ?? '-'}</td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          {row.isDefaultPurchase ? (
                            <Badge variant="primary">{bi('Beli', 'Buy')}</Badge>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => toggleDefaultMutation.mutate({ uomId: row.uomId, field: 'isDefaultPurchase' })}
                              className="h-6 px-1.5 text-[11px]"
                            >
                              {bi('Set Beli', 'Set Buy')}
                            </Button>
                          )}
                          {row.isDefaultSales ? (
                            <Badge variant="success">{bi('Jual', 'Sell')}</Badge>
                          ) : (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => toggleDefaultMutation.mutate({ uomId: row.uomId, field: 'isDefaultSales' })}
                              className="h-6 px-1.5 text-[11px]"
                            >
                              {bi('Set Jual', 'Set Sell')}
                            </Button>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right">
                        {!isBase ? (
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => removeMutation.mutate(row.uomId)}
                            aria-label={`${t('common.delete')} ${row.uom.code}`}
                            className="h-7 w-7 text-destructive hover:text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {availableUoms.length > 0 ? (
            <form
              onSubmit={form.handleSubmit((v) => addMutation.mutate(v))}
              className="space-y-3 rounded-md border border-border bg-surface-subtle/50 p-4"
            >
              <p className="text-xs font-semibold uppercase tracking-wider text-fg-muted">
                {bi('Tambah Satuan Alternatif', 'Add Alternative Unit')}
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <FormField id="pu-uom" label={t('common.unit')} required error={form.formState.errors.uomId?.message}>
                  <Select id="pu-uom" {...form.register('uomId')}>
                    <option value="">{bi('Pilih satuan...', 'Select unit...')}</option>
                    {availableUoms.map((u) => (
                      <TranslatedOption key={u.id} value={u.id} prefix={`${u.code} — `} text={u.name} />
                    ))}
                  </Select>
                </FormField>
                <FormField
                  id="pu-factor"
                  label={`${bi('Isi', 'Factor')} (${activeProduct.baseUom.code})`}
                  required
                  error={form.formState.errors.conversionFactor?.message}
                >
                  <Input id="pu-factor" placeholder="24" {...form.register('conversionFactor')} />
                </FormField>
                <FormField id="pu-barcode" label={bi('Barcode (opsional)', 'Barcode (optional)')}>
                  <Input id="pu-barcode" placeholder="899..." {...form.register('barcode')} />
                </FormField>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-4 text-sm">
                  <label className="flex items-center gap-2">
                    <Checkbox {...form.register('isDefaultPurchase')} />
                    {bi('Default Pembelian', 'Default Purchase')}
                  </label>
                  <label className="flex items-center gap-2">
                    <Checkbox {...form.register('isDefaultSales')} />
                    {bi('Default Penjualan', 'Default Sales')}
                  </label>
                </div>
                <Button type="submit" size="sm" loading={addMutation.isPending}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  {bi('Tambah Satuan', 'Add Unit')}
                </Button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}
    </ModalDialog>
  );
}
