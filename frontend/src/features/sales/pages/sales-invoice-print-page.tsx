import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { PrintLayout, usePrintCompany } from '@/components/print/print-layout';
import { TranslatedText } from '@/components/shared/translated-text';
import { Skeleton } from '@/components/ui/primitives';
import { apiGet } from '@/lib/api-client';
import { formatCurrency, formatDate, formatNumber } from '@/lib/format';
import { useT } from '@/lib/i18n/translations';
import { terbilangRupiahLocalized } from '@/lib/terbilang';
import type { SalesInvoiceItem } from './sales-invoices-page';

export default function SalesInvoicePrintPage(): ReactNode {
  const { t, bi, locale } = useT();
  const { id } = useParams<{ id: string }>();
  const companyQuery = usePrintCompany();
  const invQuery = useQuery({
    queryKey: ['sales-invoices', 'detail', id],
    enabled: Boolean(id),
    queryFn: async ({ signal }) => (await apiGet<SalesInvoiceItem>(`/sales-invoices/${id}`, undefined, signal)).data,
  });

  if (invQuery.isLoading || companyQuery.isLoading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const doc = invQuery.data;
  if (!doc) {
    return <div className="p-8 text-center text-sm text-destructive">{bi('Invoice tidak ditemukan.', 'Invoice not found.')}</div>;
  }

  const company = companyQuery.data;

  return (
    <PrintLayout title={t('print.invTitle')} docNumber={`${doc.number} · ${formatDate(doc.date)}`} backTo="/sales/invoices">
      <div className="grid grid-cols-2 gap-4 rounded border border-slate-200 p-4 text-xs">
        <div>
          <p className="font-semibold uppercase text-slate-500">{t('print.billTo')}</p>
          <p className="mt-1 text-sm font-bold text-slate-900">{doc.customer.name}</p>
          <p className="text-slate-600">{t('common.code')}: {doc.customer.code}</p>
        </div>
        <div className="text-right">
          <p className="text-slate-600">Ref. SO: {doc.salesOrder.number}</p>
          <p className="text-slate-600">{t('print.dueDate')}: {formatDate(doc.dueDate)}</p>
          {doc.taxInvoiceNo && <p className="font-mono text-slate-700">{t('print.taxInvoiceNo')}: {doc.taxInvoiceNo}</p>}
        </div>
      </div>

      <table className="w-full border-collapse text-xs">
        <thead>
          <tr className="border-y-2 border-slate-800 bg-slate-50 text-left">
            <th className="py-2 px-2">No</th>
            <th className="py-2 px-2">{t('common.product')}</th>
            <th className="py-2 px-2 text-right">Qty</th>
            <th className="py-2 px-2">{t('common.unit')}</th>
            <th className="py-2 px-2 text-right">{bi('Harga', 'Price')}</th>
            <th className="py-2 px-2 text-right">{t('common.discount')}</th>
            <th className="py-2 px-2 text-right">{t('common.total')}</th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((line, i) => (
            <tr key={line.id} className="border-b border-slate-200">
              <td className="py-2 px-2">{i + 1}</td>
              <td className="py-2 px-2">
                <span className="font-mono">{line.product.sku}</span> — <TranslatedText text={line.product.name} />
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

      <div className="flex items-start justify-between gap-6">
        <div className="flex-1 space-y-3 text-xs">
          <div>
            <p className="font-semibold text-slate-700">{t('print.inWords')}</p>
            <p className="mt-1 italic text-slate-900">{terbilangRupiahLocalized(doc.grandTotal, locale)}</p>
          </div>
          {company?.bankName && (
            <div className="rounded border border-slate-200 bg-slate-50 p-3">
              <p className="font-semibold text-slate-700">{t('print.bankTransfer')}</p>
              <p className="mt-0.5 text-slate-900">
                {company.bankName} — <span className="font-mono font-semibold">{company.bankAccountNumber}</span>
              </p>
              {company.bankAccountName && <p className="text-slate-600">a.n. {company.bankAccountName}</p>}
            </div>
          )}
          {company?.invoiceFooter && (
            <p className="text-slate-500">
              <TranslatedText text={company.invoiceFooter} />
            </p>
          )}
        </div>

        <div className="w-64 space-y-1 text-xs">
          <div className="flex justify-between">
            <span>{t('common.subtotal')}</span>
            <span className="font-mono">{formatCurrency(doc.subtotal)}</span>
          </div>
          <div className="flex justify-between">
            <span>{t('print.lineDiscount')}</span>
            <span className="font-mono">-{formatCurrency(doc.discountTotal)}</span>
          </div>
          {Number(doc.headerDiscountAmount) > 0 && (
            <div className="flex justify-between">
              <span>{t('print.headerDiscount')}</span>
              <span className="font-mono">-{formatCurrency(doc.headerDiscountAmount)}</span>
            </div>
          )}
          <div className="flex justify-between">
            <span>DPP</span>
            <span className="font-mono">{formatCurrency(doc.dppTotal)}</span>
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

      <div className="mt-10 flex justify-end text-center text-xs">
        <div className="w-56">
          <p className="text-slate-600">{t('print.regards')}</p>
          <div className="h-16" />
          <p className="font-semibold text-slate-900">{company?.signatoryName || '( ............................ )'}</p>
          {company?.signatoryTitle && <p className="text-slate-500">{company.signatoryTitle}</p>}
        </div>
      </div>
    </PrintLayout>
  );
}
