import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { PrintLayout } from '@/components/print/print-layout';
import { TranslatedText } from '@/components/shared/translated-text';
import { Skeleton } from '@/components/ui/primitives';
import { apiGet } from '@/lib/api-client';
import { formatDate, formatNumber } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import type { DeliveryOrderItem } from './delivery-orders-page';

export default function DeliveryOrderPrintPage(): ReactNode {
  const { t } = useT();
  const { id } = useParams<{ id: string }>();
  const doQuery = useQuery({
    queryKey: ['delivery-orders', 'detail', id],
    enabled: Boolean(id),
    queryFn: async ({ signal }) => (await apiGet<DeliveryOrderItem>(`/delivery-orders/${id}`, undefined, signal)).data,
  });

  if (doQuery.isLoading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const doc = doQuery.data;
  if (!doc) {
    return <div className="p-8 text-center text-sm text-destructive">Surat Jalan tidak ditemukan.</div>;
  }

  return (
    <PrintLayout title={t('print.doTitle')} docNumber={`${doc.number} · ${formatDate(doc.date)}`} backTo="/sales/deliveries">
      <div className="grid grid-cols-2 gap-4 rounded border border-slate-200 p-4 text-xs">
        <div>
          <p className="font-semibold uppercase text-slate-500">{t('print.shipAddress')}</p>
          <p className="mt-1 text-slate-900">{doc.shippingAddress || '-'}</p>
          <p className="mt-1 text-slate-600">Ref. SO: {doc.salesOrder.number}</p>
        </div>
        <div className="text-right">
          <p className="font-semibold uppercase text-slate-500">{t('print.fleetDetail')}</p>
          <p className="mt-1 text-slate-900">
            {t('common.warehouse')}: {doc.warehouse.code} — {doc.warehouse.name}
          </p>
          <p className="text-slate-600">Vehicle: {doc.vehicleNo || '-'}</p>
          <p className="text-slate-600">Driver: {doc.driverName || '-'}</p>
        </div>
      </div>

      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-y-2 border-slate-800 bg-slate-50 text-left">
            <th className="py-2 px-2">No</th>
            <th className="py-2 px-2">Kode SKU</th>
            <th className="py-2 px-2">Nama Barang</th>
            <th className="py-2 px-2 text-right">Qty</th>
            <th className="py-2 px-2">Satuan</th>
            <th className="py-2 px-2">Keterangan</th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((line, i) => (
            <tr key={line.id} className="border-b border-slate-200">
              <td className="py-2 px-2">{i + 1}</td>
              <td className="py-2 px-2 font-mono">{line.product.sku}</td>
              <td className="py-2 px-2 font-medium">
                <TranslatedText text={line.product.name} />
              </td>
              <td className="py-2 px-2 text-right font-mono font-semibold">{formatNumber(line.qty)}</td>
              <td className="py-2 px-2">{line.uom.code}</td>
              <td className="py-2 px-2 text-slate-500">Baik / Lengkap</td>
            </tr>
          ))}
        </tbody>
      </table>

      {doc.notes && (
        <div className="text-xs">
          <p className="font-semibold text-slate-700">Catatan Pengiriman:</p>
          <p className="text-slate-600">{doc.notes}</p>
        </div>
      )}

      <div className="mt-12 grid grid-cols-3 gap-6 text-center text-xs">
        <div>
          <p className="text-slate-600">{t('print.warehouseDept')}</p>
          <div className="h-16" />
          <p className="border-t border-slate-400 pt-1 text-slate-700">Signature</p>
        </div>
        <div>
          <p className="text-slate-600">{t('print.driver')}</p>
          <div className="h-16" />
          <p className="border-t border-slate-400 pt-1 text-slate-700">{doc.driverName || 'Signature'}</p>
        </div>
        <div>
          <p className="text-slate-600">{t('print.receivedBy')}</p>
          <div className="h-16" />
          <p className="border-t border-slate-400 pt-1 text-slate-700">Nama, Tanda Tangan & Stempel</p>
        </div>
      </div>
    </PrintLayout>
  );
}
