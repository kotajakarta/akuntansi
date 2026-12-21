import type { ReactNode } from 'react';
import { Badge, type BadgeVariant } from '@/components/ui/primitives';
import { useT, type TranslationKey } from '@/lib/i18n/translations';

const DOC_STATUS_MAP: Record<string, { labelKey: TranslationKey; variant: BadgeVariant }> = {
  DRAFT: { labelKey: 'status.DRAFT', variant: 'neutral' },
  SUBMITTED: { labelKey: 'status.SUBMITTED', variant: 'info' },
  APPROVED: { labelKey: 'status.APPROVED', variant: 'primary' },
  CONFIRMED: { labelKey: 'status.CONFIRMED', variant: 'primary' },
  IN_TRANSIT: { labelKey: 'status.IN_TRANSIT', variant: 'warning' },
  PARTIALLY_RECEIVED: { labelKey: 'status.PARTIALLY_RECEIVED', variant: 'warning' },
  RECEIVED: { labelKey: 'status.RECEIVED', variant: 'success' },
  PARTIALLY_SHIPPED: { labelKey: 'status.PARTIALLY_SHIPPED', variant: 'warning' },
  SHIPPED: { labelKey: 'status.SHIPPED', variant: 'info' },
  COMPLETED: { labelKey: 'status.COMPLETED', variant: 'success' },
  POSTED: { labelKey: 'status.POSTED', variant: 'success' },
  REJECTED: { labelKey: 'status.REJECTED', variant: 'destructive' },
  CANCELLED: { labelKey: 'status.CANCELLED', variant: 'destructive' },
};

const PAY_STATUS_MAP: Record<string, { labelKey: TranslationKey; variant: BadgeVariant }> = {
  UNPAID: { labelKey: 'status.UNPAID', variant: 'destructive' },
  PARTIAL: { labelKey: 'status.PARTIAL', variant: 'warning' },
  PAID: { labelKey: 'status.PAID', variant: 'success' },
};

export function DocStatusBadge({ status }: { status: string }): ReactNode {
  const { t } = useT();
  const cfg = DOC_STATUS_MAP[status];
  return (
    <Badge variant={cfg?.variant ?? 'neutral'} dot>
      {cfg ? t(cfg.labelKey) : status}
    </Badge>
  );
}

export function PaymentStatusBadge({ status }: { status: string }): ReactNode {
  const { t } = useT();
  const cfg = PAY_STATUS_MAP[status];
  return (
    <Badge variant={cfg?.variant ?? 'neutral'} dot>
      {cfg ? t(cfg.labelKey) : status}
    </Badge>
  );
}
