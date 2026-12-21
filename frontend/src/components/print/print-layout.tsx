import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { apiGet } from '@/lib/api-client';
import { useT } from '@/lib/i18n/translations';

export type PrintCompanyInfo = {
  name: string;
  legalName: string | null;
  address: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  npwp: string | null;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankAccountName: string | null;
  signatoryName: string | null;
  signatoryTitle: string | null;
  invoiceFooter: string | null;
};

export function usePrintCompany() {
  return useQuery({
    queryKey: ['settings', 'company'],
    queryFn: async () => (await apiGet<PrintCompanyInfo>('/settings/company')).data,
  });
}

/** Layout cetak A4 siap PDF (`window.print()`) dengan identitas perusahaan dari CompanySetting. */
export function PrintLayout({
  title,
  docNumber,
  backTo,
  children,
}: {
  title: string;
  docNumber: string;
  backTo: string;
  children: ReactNode;
}): ReactNode {
  const { t, bi } = useT();
  const navigate = useNavigate();
  const company = usePrintCompany();

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="print-hidden flex items-center justify-between gap-2">
        <Button variant="outline" size="sm" onClick={() => navigate(backTo)}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t('common.back')}
        </Button>
        <Button size="sm" onClick={() => window.print()}>
          <Printer className="h-4 w-4" aria-hidden="true" />
          {t('common.printPdf')}
        </Button>
      </div>

      <article className="print-sheet rounded-md border border-border bg-white p-8 text-slate-900 shadow-sm">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
          <div className="space-y-0.5">
            <h1 className="text-lg font-bold tracking-tight text-slate-900">
              {company.data?.name ?? bi('Nama Perusahaan', 'Company Name')}
            </h1>
            {company.data?.legalName ? <p className="text-xs font-medium text-slate-600">{company.data.legalName}</p> : null}
            {company.data?.address ? <p className="text-xs text-slate-600">{company.data.address}</p> : null}
            <p className="text-xs text-slate-600">
              {[company.data?.city, company.data?.phone, company.data?.email].filter(Boolean).join(' · ')}
            </p>
            {company.data?.npwp ? <p className="font-mono text-xs text-slate-600">NPWP: {company.data.npwp}</p> : null}
          </div>
          <div className="text-right">
            <p className="text-xl font-bold uppercase tracking-wide text-slate-900">{title}</p>
            <p className="mt-1 font-mono text-sm font-semibold text-slate-700">{docNumber}</p>
          </div>
        </header>

        <div className="mt-6 space-y-6">{children}</div>
      </article>
    </div>
  );
}
