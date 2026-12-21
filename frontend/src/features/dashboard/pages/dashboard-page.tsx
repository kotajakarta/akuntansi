import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, FolderTree, Package, Percent, Ruler, Settings, Tags, Users, Warehouse } from 'lucide-react';
import { Link } from 'react-router-dom';
import { PageHeader } from '@/components/layout/page-header';
import { Badge, Card } from '@/components/ui/primitives';
import { apiGet } from '@/lib/api-client';
import { hasPermission, ROLE_LABELS, type Permission } from '@/lib/permissions';
import { useAuthStore } from '@/stores/auth.store';

type CompanySetting = {
  name: string;
  legalName: string | null;
  city: string | null;
  isPkp: boolean;
  npwp: string | null;
  timezone: string;
};

const QUICK_LINKS: { label: string; desc: string; to: string; icon: typeof Package; permission: Permission }[] = [
  { label: 'Produk', desc: 'SKU, harga jual, HPP, dan multi-satuan', to: '/master/products', icon: Package, permission: 'master.read' },
  { label: 'Kategori', desc: 'Struktur pengelompokan produk', to: '/master/categories', icon: FolderTree, permission: 'master.read' },
  { label: 'Satuan (UOM)', desc: 'Satuan dasar dan alternatif', to: '/master/uoms', icon: Ruler, permission: 'master.read' },
  { label: 'Gudang', desc: 'Lokasi stok normal dan barang rusak', to: '/master/warehouses', icon: Warehouse, permission: 'master.read' },
  { label: 'Supplier', desc: 'Pemasok, NPWP, dan termin pembelian', to: '/master/suppliers', icon: Building2, permission: 'master.read' },
  { label: 'Customer', desc: 'Pelanggan, termin, dan batas kredit', to: '/master/customers', icon: Users, permission: 'master.read' },
  { label: 'Daftar Harga', desc: 'Harga grosir/retail & resolusi harga', to: '/master/price-lists', icon: Tags, permission: 'master.read' },
  { label: 'Tarif Pajak', desc: 'Konfigurasi PPN & faktor DPP', to: '/master/tax-rates', icon: Percent, permission: 'master.read' },
  { label: 'Pengaturan Perusahaan', desc: 'Identitas, PKP, bank, dan approval', to: '/settings/company', icon: Settings, permission: 'settings.read' },
];

export function DashboardPage(): ReactNode {
  const user = useAuthStore((s) => s.user);
  const company = useQuery({
    queryKey: ['settings', 'company'],
    queryFn: async () => (await apiGet<CompanySetting>('/settings/company')).data,
  });

  const visibleLinks = QUICK_LINKS.filter((item) => hasPermission(user?.roles, item.permission));

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Selamat datang, ${user?.fullName ?? 'Pengguna'}`}
        description="Ringkasan identitas perusahaan dan akses cepat modul Master Data. KPI eksekutif & grafik tren hadir di Fase 6."
      />

      {company.data ? (
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-fg-subtle">Identitas Perusahaan</p>
              <h2 className="mt-1 text-lg font-semibold text-fg">{company.data.name}</h2>
              <p className="text-sm text-fg-muted">
                {[company.data.legalName, company.data.city, company.data.timezone].filter(Boolean).join(' · ')}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={company.data.isPkp ? 'success' : 'neutral'}>
                {company.data.isPkp ? 'PKP' : 'Non-PKP'}
              </Badge>
              {user?.roles.map((role) => (
                <Badge key={role} variant="primary">
                  {ROLE_LABELS[role]}
                </Badge>
              ))}
            </div>
          </div>
        </Card>
      ) : null}

      <div>
        <h2 className="mb-3 text-sm font-semibold text-fg">Akses Cepat Modul</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {visibleLinks.map((item) => {
            const Icon = item.icon;
            return (
              <Link key={item.to} to={item.to} className="group block">
                <Card className="flex items-start gap-3 p-4 transition-colors group-hover:border-primary/50 group-hover:bg-surface-hover/30">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary-muted text-primary">
                    <Icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-fg group-hover:text-primary">{item.label}</p>
                    <p className="mt-0.5 text-xs text-fg-muted">{item.desc}</p>
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
