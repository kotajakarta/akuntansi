import type { ReactNode } from 'react';
import { Construction } from 'lucide-react';
import { PageHeader } from '@/components/layout/page-header';
import { EmptyState } from '@/components/shared/shared';

export function ComingSoonPage({ title }: { title: string }): ReactNode {
  return (
    <div className="space-y-6">
      <PageHeader title={title} description="Antarmuka modul transaksi ini dijadwalkan pada Fase 6." />
      <EmptyState
        icon={<Construction className="h-5 w-5 text-primary" aria-hidden="true" />}
        title={`UI ${title} segera hadir di Fase 6`}
        description="API backend untuk modul ini sudah siap dan terverifikasi. Antarmuka transaksi lengkap akan diaktifkan di fase berikutnya."
      />
    </div>
  );
}
