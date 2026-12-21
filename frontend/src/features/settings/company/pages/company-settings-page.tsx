import { useEffect, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Save } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { vmsg } from '@/lib/i18n/validation';
import { PageHeader } from '@/components/layout/page-header';
import { ErrorState, FormField } from '@/components/shared/shared';
import { TranslateInputButton } from '@/components/shared/translated-text';
import { Button } from '@/components/ui/button';
import { Checkbox, Input, Select, Textarea } from '@/components/ui/input';
import { Card, Skeleton } from '@/components/ui/primitives';
import { ApiError, apiGet, apiList, apiPatch } from '@/lib/api-client';
import { useT } from '@/lib/i18n/translations';
import { hasPermission } from '@/lib/permissions';
import { useAuthStore } from '@/stores/auth.store';
import type { TaxRateItem } from '@/features/master-data/tax-rates/pages/tax-rates-page';

type CompanySettingData = {
  id: number;
  name: string;
  legalName: string | null;
  address: string | null;
  city: string | null;
  province: string | null;
  postalCode: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  npwp: string | null;
  nitku: string | null;
  isPkp: boolean;
  bankName: string | null;
  bankAccountNumber: string | null;
  bankAccountName: string | null;
  signatoryName: string | null;
  signatoryTitle: string | null;
  invoiceFooter: string | null;
  timezone: 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura';
  defaultTaxRateId: string | null;
  poApprovalThreshold: string;
};

const companySchema = z.object({
  name: z.string().trim().min(1, vmsg('Nama perusahaan wajib diisi', 'Company name is required')).max(200),
  legalName: z.string().max(200).optional(),
  address: z.string().max(500).optional(),
  city: z.string().max(100).optional(),
  province: z.string().max(100).optional(),
  postalCode: z.string().max(10).optional(),
  phone: z.string().max(30).optional(),
  email: z.string().max(150).optional(),
  website: z.string().max(200).optional(),
  npwp: z.string().optional(),
  nitku: z.string().optional(),
  isPkp: z.boolean(),
  bankName: z.string().max(100).optional(),
  bankAccountNumber: z.string().max(30).optional(),
  bankAccountName: z.string().max(150).optional(),
  signatoryName: z.string().max(150).optional(),
  signatoryTitle: z.string().max(100).optional(),
  invoiceFooter: z.string().max(1000).optional(),
  timezone: z.enum(['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura']),
  defaultTaxRateId: z.string().optional(),
  poApprovalThreshold: z.string().regex(/^\d{1,16}(\.\d{1,2})?$/, vmsg('Angka ≥ 0 (maks 2 desimal)', 'Number ≥ 0 (max 2 decimals)')),
});

type CompanyForm = z.infer<typeof companySchema>;

export default function CompanySettingsPage(): ReactNode {
  const { t, bi } = useT();
  const roles = useAuthStore((s) => s.user?.roles);
  const canEdit = hasPermission(roles, 'settings.manage');
  const qc = useQueryClient();

  const query = useQuery({
    queryKey: ['settings', 'company'],
    queryFn: async () => (await apiGet<CompanySettingData>('/settings/company')).data,
  });

  const taxRates = useQuery({
    queryKey: ['tax-rates', 'options'],
    queryFn: () => apiList<TaxRateItem>('/tax-rates', { limit: 100, isActive: true }),
    staleTime: 60_000,
  });

  const form = useForm<CompanyForm>({
    resolver: zodResolver(companySchema),
    defaultValues: {
      name: '',
      legalName: '',
      address: '',
      city: '',
      province: '',
      postalCode: '',
      phone: '',
      email: '',
      website: '',
      npwp: '',
      nitku: '',
      isPkp: false,
      bankName: '',
      bankAccountNumber: '',
      bankAccountName: '',
      signatoryName: '',
      signatoryTitle: '',
      invoiceFooter: '',
      timezone: 'Asia/Jakarta',
      defaultTaxRateId: '',
      poApprovalThreshold: '0',
    },
  });

  useEffect(() => {
    const d = query.data;
    if (!d) return;
    form.reset({
      name: d.name,
      legalName: d.legalName ?? '',
      address: d.address ?? '',
      city: d.city ?? '',
      province: d.province ?? '',
      postalCode: d.postalCode ?? '',
      phone: d.phone ?? '',
      email: d.email ?? '',
      website: d.website ?? '',
      npwp: d.npwp ?? '',
      nitku: d.nitku ?? '',
      isPkp: d.isPkp,
      bankName: d.bankName ?? '',
      bankAccountNumber: d.bankAccountNumber ?? '',
      bankAccountName: d.bankAccountName ?? '',
      signatoryName: d.signatoryName ?? '',
      signatoryTitle: d.signatoryTitle ?? '',
      invoiceFooter: d.invoiceFooter ?? '',
      timezone: d.timezone,
      defaultTaxRateId: d.defaultTaxRateId ?? '',
      poApprovalThreshold: d.poApprovalThreshold,
    });
  }, [query.data, form]);

  const saveMutation = useMutation({
    mutationFn: async (v: CompanyForm) => {
      const payload: Record<string, unknown> = {
        name: v.name.trim(),
        isPkp: v.isPkp,
        timezone: v.timezone,
        poApprovalThreshold: v.poApprovalThreshold,
      };
      const optFields = [
        'legalName',
        'address',
        'city',
        'province',
        'postalCode',
        'phone',
        'email',
        'website',
        'npwp',
        'nitku',
        'bankName',
        'bankAccountNumber',
        'bankAccountName',
        'signatoryName',
        'signatoryTitle',
        'invoiceFooter',
        'defaultTaxRateId',
      ] as const;
      for (const k of optFields) {
        const val = v[k]?.trim();
        if (val) payload[k] = val;
      }
      return apiPatch<CompanySettingData>('/settings/company', payload);
    },
    onSuccess: () => {
      toast.success(bi('Pengaturan perusahaan disimpan', 'Company settings saved'));
      void qc.invalidateQueries({ queryKey: ['settings', 'company'] });
    },
    onError: (err) => toast.error(err instanceof ApiError ? err.message : bi('Gagal menyimpan pengaturan', 'Failed to save settings')),
  });

  if (query.isLoading) {
    return (
      <div className="max-w-5xl space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  if (query.error) {
    return <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />;
  }

  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader
        title={t('settings.company.title')}
        description={t('settings.company.desc')}
      />

      <form onSubmit={form.handleSubmit((v) => saveMutation.mutate(v))} className="space-y-6">
        <Card className="space-y-4 p-5">
          <h2 className="text-sm font-semibold text-fg">{bi('Identitas & Kontak', 'Identity & Contact')}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="cs-name" label={bi('Nama Perusahaan', 'Company Name')} required error={form.formState.errors.name?.message}>
              <Input id="cs-name" disabled={!canEdit} {...form.register('name')} />
            </FormField>
            <FormField id="cs-legal" label={bi('Nama Badan Hukum', 'Legal Entity Name')}>
              <Input id="cs-legal" disabled={!canEdit} {...form.register('legalName')} />
            </FormField>
          </div>
          <FormField id="cs-addr" label={bi('Alamat', 'Address')}>
            <Textarea id="cs-addr" disabled={!canEdit} {...form.register('address')} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="cs-city" label={bi('Kota', 'City')}>
              <Input id="cs-city" disabled={!canEdit} {...form.register('city')} />
            </FormField>
            <FormField id="cs-prov" label={bi('Provinsi', 'Province')}>
              <Input id="cs-prov" disabled={!canEdit} {...form.register('province')} />
            </FormField>
            <FormField id="cs-zip" label={bi('Kode Pos', 'Postal Code')}>
              <Input id="cs-zip" disabled={!canEdit} {...form.register('postalCode')} />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="cs-phone" label={bi('Telepon', 'Phone')}>
              <Input id="cs-phone" type="tel" disabled={!canEdit} {...form.register('phone')} />
            </FormField>
            <FormField id="cs-email" label="Email">
              <Input id="cs-email" type="email" disabled={!canEdit} {...form.register('email')} />
            </FormField>
            <FormField id="cs-web" label="Website" hint={bi('Diawali https://', 'Starts with https://')}>
              <Input id="cs-web" type="url" disabled={!canEdit} {...form.register('website')} />
            </FormField>
          </div>
        </Card>

        <Card className="space-y-4 p-5">
          <h2 className="text-sm font-semibold text-fg">{bi('Perpajakan & Operasional', 'Tax & Operations')}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="cs-npwp" label={bi('NPWP (16 digit)', 'NPWP (16 digits)')}>
              <Input id="cs-npwp" disabled={!canEdit} {...form.register('npwp')} />
            </FormField>
            <FormField id="cs-nitku" label={bi('NITKU (22 digit)', 'NITKU (22 digits)')}>
              <Input id="cs-nitku" disabled={!canEdit} {...form.register('nitku')} />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="cs-tz" label={bi('Zona Waktu', 'Timezone')}>
              <Select id="cs-tz" disabled={!canEdit} {...form.register('timezone')}>
                <option value="Asia/Jakarta">{bi('WIB (Asia/Jakarta)', 'Western Indonesia Time (Asia/Jakarta)')}</option>
                <option value="Asia/Makassar">{bi('WITA (Asia/Makassar)', 'Central Indonesia Time (Asia/Makassar)')}</option>
                <option value="Asia/Jayapura">{bi('WIT (Asia/Jayapura)', 'Eastern Indonesia Time (Asia/Jayapura)')}</option>
              </Select>
            </FormField>
            <FormField id="cs-tax" label={bi('Tarif PPN Default', 'Default VAT Rate')}>
              <Select id="cs-tax" disabled={!canEdit} {...form.register('defaultTaxRateId')}>
                <option value="">{bi('— Pilih tarif —', '— Select tax rate —')}</option>
                {(taxRates.data?.items ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} ({t.ratePercent}%)
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField
              id="cs-po"
              label={bi('Ambang Auto-Approve PO (IDR)', 'PO Auto-Approve Threshold (IDR)')}
              hint={bi('0 berarti semua PO butuh approval Manager.', '0 means all POs require Manager approval.')}
              error={form.formState.errors.poApprovalThreshold?.message}
            >
              <Input id="cs-po" inputMode="decimal" disabled={!canEdit} {...form.register('poApprovalThreshold')} />
            </FormField>
          </div>
          <label className="flex items-center gap-2 text-sm text-fg">
            <Checkbox disabled={!canEdit} {...form.register('isPkp')} />
            {bi('Perusahaan berstatus PKP (memungut PPN pada penjualan)', 'Company is PKP-registered (collects VAT on sales)')}
          </label>
        </Card>

        <Card className="space-y-4 p-5">
          <h2 className="text-sm font-semibold text-fg">{bi('Rekening Bank & Penandatangan Dokumen', 'Bank Account & Document Signatory')}</h2>
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="cs-bank" label={bi('Nama Bank', 'Bank Name')}>
              <Input id="cs-bank" disabled={!canEdit} {...form.register('bankName')} />
            </FormField>
            <FormField id="cs-rek" label={bi('Nomor Rekening', 'Account Number')}>
              <Input id="cs-rek" disabled={!canEdit} {...form.register('bankAccountNumber')} />
            </FormField>
            <FormField id="cs-an" label={bi('Atas Nama', 'Account Holder')}>
              <Input id="cs-an" disabled={!canEdit} {...form.register('bankAccountName')} />
            </FormField>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="cs-sig" label={bi('Nama Penandatangan', 'Signatory Name')}>
              <Input id="cs-sig" disabled={!canEdit} {...form.register('signatoryName')} />
            </FormField>
            <FormField id="cs-sigt" label={bi('Jabatan', 'Title / Position')}>
              <Input id="cs-sigt" disabled={!canEdit} {...form.register('signatoryTitle')} />
            </FormField>
          </div>
          <FormField id="cs-foot" label={bi('Catatan Kaki Invoice', 'Invoice Footer')}>
            <div className="space-y-1.5">
              <Textarea id="cs-foot" disabled={!canEdit} {...form.register('invoiceFooter')} />
              {canEdit ? (
                <div className="flex justify-end">
                  <TranslateInputButton
                    value={form.watch('invoiceFooter')}
                    onTranslated={(val) => form.setValue('invoiceFooter', val, { shouldDirty: true })}
                  />
                </div>
              ) : null}
            </div>
          </FormField>
        </Card>

        {canEdit ? (
          <div className="flex justify-end">
            <Button type="submit" loading={saveMutation.isPending}>
              <Save className="h-4 w-4" aria-hidden="true" />
              {t('common.save')}
            </Button>
          </div>
        ) : null}
      </form>
    </div>
  );
}
