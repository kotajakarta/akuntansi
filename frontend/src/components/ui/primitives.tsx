import type { HTMLAttributes, LabelHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function Label({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>): ReactNode {
  return <label className={cn('text-sm font-medium text-fg', className)} {...props} />;
}

export type BadgeVariant = 'neutral' | 'primary' | 'success' | 'warning' | 'destructive' | 'info';

const BADGE_VARIANTS: Record<BadgeVariant, string> = {
  neutral: 'bg-surface-subtle text-fg-muted border-border',
  primary: 'bg-primary-muted text-primary border-primary/20',
  success: 'bg-success-muted text-success-fg border-success/25',
  warning: 'bg-warning-muted text-warning-fg border-warning/25',
  destructive: 'bg-destructive-muted text-destructive border-destructive/25',
  info: 'bg-info-muted text-info-fg border-info/25',
};

export function Badge({
  variant = 'neutral',
  className,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { variant?: BadgeVariant }): ReactNode {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap',
        BADGE_VARIANTS[variant],
        className,
      )}
      {...props}
    />
  );
}

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>): ReactNode {
  return (
    <div
      className={cn('rounded-md border border-border bg-surface shadow-[var(--shadow-sm)]', className)}
      {...props}
    />
  );
}

export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>): ReactNode {
  return <div className={cn('animate-pulse rounded-md bg-surface-subtle', className)} {...props} />;
}
