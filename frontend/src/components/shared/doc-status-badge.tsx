import type { ReactNode } from 'react';
import { Badge, type BadgeVariant } from '@/components/ui/primitives';

const DOC_STATUS_MAP: Record<string, { label: string; variant: BadgeVariant }> = {
  DRAFT: { label: 'Draft', variant: 'neutral' },
  SUBMITTED: { label: 'Diajukan', variant: 'info' },
  APPROVED: { label: 'Disetujui', variant: 'primary' },
  CONFIRMED: { label: 'Dikonfirmasi', variant: 'primary' },
  IN_TRANSIT: { label: 'Dalam Pengiriman', variant: 'warning' },
  PARTIALLY_RECEIVED: { label: 'Diterima Sebagian', variant: 'warning' },
  RECEIVED: { label: 'Diterima', variant: 'success' },
  PARTIALLY_SHIPPED: { label: 'Dikirim Sebagian', variant: 'warning' },
  SHIPPED: { label: 'Terkirim', variant: 'info' },
  COMPLETED: { label: 'Selesai', variant: 'success' },
  POSTED: { label: 'Diposting', variant: 'success' },
  REJECTED: { label: 'Ditolak', variant: 'destructive' },
  CANCELLED: { label: 'Dibatalkan', variant: 'destructive' },
};

const PAY_STATUS_MAP: Record<string, { label: string; variant: BadgeVariant }> = {
  UNPAID: { label: 'Belum Lunas', variant: 'destructive' },
  PARTIAL: { label: 'Sebagian', variant: 'warning' },
  PAID: { label: 'Lunas', variant: 'success' },
};

export function DocStatusBadge({ status }: { status: string }): ReactNode {
  const cfg = DOC_STATUS_MAP[status] ?? { label: status, variant: 'neutral' as const };
  return (
    <Badge variant={cfg.variant} dot>
      {cfg.label}
    </Badge>
  );
}

export function PaymentStatusBadge({ status }: { status: string }): ReactNode {
  const cfg = PAY_STATUS_MAP[status] ?? { label: status, variant: 'neutral' as const };
  return (
    <Badge variant={cfg.variant} dot>
      {cfg.label}
    </Badge>
  );
}
