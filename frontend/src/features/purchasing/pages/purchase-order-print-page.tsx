import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { PrintLayout, usePrintCompany } from '@/components/print/print-layout';
import { Skeleton } from '@/components/ui/primitives';
import { apiGet } from '@/lib/api-client';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import { terbilangRupiahLocalized } from '@/lib/terbilang';
import { TranslatedText } from '@/components/shared/translated-text';
import type { PurchaseOrderItem } from './purchase-orders-page';

export default function PurchaseOrderPrintPage(): ReactNode {
  const { t, bi, locale } = useT();
  const { id } = useParams<{ id: string }>();
  const companyQuery = usePrintCompany();
  const poQuery = useQuery({
    queryKey: ['purchase-orders', 'detail', id],
    enabled: Boolean(id),
    queryFn: async ({ signal }) => (await apiGet<PurchaseOrderItem>(`/purchase-orders/${id}`, undefined, signal)).data,
  });

  if (poQuery.isLoading || companyQuery.isLoading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const doc = poQuery.data;
  if (!doc) {
    return <div className="p-8 text-center text-sm text-destructive">{bi('Purchase Order tidak ditemukan.', 'Purchase Order not found.')}</div>;
  }

  return (
    <PrintLayout
      title={t('print.poTitle')}
      docNumber={`${doc.number} · ${formatDate(doc.date)}`}
      backTo="/purchasing/orders"
    >
      <div className="mb-6 grid grid-cols-2 gap-4 rounded border border-slate-200 p-4 text-xs">
        <div>
          <p className="font-semibold uppercase text-slate-500">{t('print.toSupplier')}</p>
          <p className="mt-1 text-sm font-bold text-slate-900">{doc.supplier.name}</p>
          <p className="text-slate-600">{t('common.code')}: {doc.supplier.code}</p>
        </div>
        <div className="text-right">
          <p className="font-semibold uppercase text-slate-500">{t('print.shipInfo')}</p>
          <p className="mt-1 text-slate-900">
            {t('common.warehouse')}: {doc.warehouse.code} — {doc.warehouse.name}
          </p>
          <p className="text-slate-600">{bi('Termin', 'Terms')}: {doc.paymentTermDays} {t('common.days')}</p>
          {doc.expectedDate && <p className="text-slate-600">ETA: {formatDate(doc.expectedDate)}</p>}
        </div>
      </div>

      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-y-2 border-slate-800 bg-slate-50 text-left">
            <th className="py-2 px-2">No</th>
            <th className="py-2 px-2">{bi('Kode / Produk', 'Code / Product')}</th>
            <th className="py-2 px-2 text-right">Qty</th>
            <th className="py-2 px-2">{t('common.unit')}</th>
            <th className="py-2 px-2 text-right">{bi('Harga Satuan', 'Unit Price')}</th>
            <th className="py-2 px-2 text-right">{t('common.discount')}</th>
            <th className="py-2 px-2 text-right">{t('common.subtotal')}</th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((line, i) => (
            <tr key={line.id} className="border-b border-slate-200">
              <td className="py-2 px-2">{i + 1}</td>
              <td className="py-2 px-2">
                <span className="font-mono font-medium">{line.product.sku}</span> — <TranslatedText text={line.product.name} />
              </td>
              <td className="py-2 px-2 text-right font-mono">{formatNumber(line.qty)}</td>
              <td className="py-2 px-2">{line.uom.code}</td>
              <td className="py-2 px-2 text-right font-mono">{formatCurrency(line.unitPrice)}</td>
              <td className="py-2 px-2 text-right font-mono">{formatCurrency(line.discountAmount)}</td>
              <td className="py-2 px-2 text-right font-mono font-medium">{formatCurrency(line.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-6 flex items-start justify-between gap-6">
        <div className="flex-1 text-xs">
          <p className="font-semibold text-slate-700">{t('print.inWords')}</p>
          <p className="mt-1 italic text-slate-900">{terbilangRupiahLocalized(doc.grandTotal, locale)}</p>
          {doc.notes && (
            <div className="mt-3">
              <p className="font-semibold text-slate-700">{t('common.notes')}:</p>
              <p className="text-slate-600"><TranslatedText text={doc.notes} /></p>
            </div>
          )}
        </div>
        <div className="w-64 space-y-1 text-xs">
          <div className="flex justify-between">
            <span>{t('common.subtotal')}</span>
            <span className="font-mono">{formatCurrency(doc.subtotal)}</span>
          </div>
          <div className="flex justify-between">
            <span>{t('common.discount')}</span>
            <span className="font-mono">-{formatCurrency(doc.discountTotal)}</span>
          </div>
          <div className="flex justify-between">
            <span>{t('common.tax')}</span>
            <span className="font-mono">{formatCurrency(doc.taxTotal)}</span>
          </div>
          <div className="flex justify-between border-t-2 border-slate-800 pt-1.5 text-sm font-bold">
            <span>{t('common.grandTotal')}</span>
            <span className="font-mono">{formatCurrency(doc.grandTotal)}</span>
          </div>
        </div>
      </div>

      <div className="mt-12 grid grid-cols-2 gap-8 text-center text-xs">
        <div>
          <p className="text-slate-600">{t('print.approvedBy')}</p>
          <div className="h-16" />
          <p className="font-semibold text-slate-900">{companyQuery.data?.signatoryName || '( ............................ )'}</p>
          {companyQuery.data?.signatoryTitle && <p className="text-slate-500">{companyQuery.data.signatoryTitle}</p>}
        </div>
        <div>
          <p className="text-slate-600">{t('print.supplierConfirm')}</p>
          <div className="h-16" />
          <p className="font-semibold text-slate-900">{doc.supplier.name}</p>
        </div>
      </div>
    </PrintLayout>
  );
}
