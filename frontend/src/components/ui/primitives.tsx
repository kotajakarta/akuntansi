import type { HTMLAttributes, LabelHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function Label({ className, ...props }: LabelHTMLAttributes<HTMLLabelElement>): ReactNode {
  return <label className={cn('text-[13px] font-medium text-fg', className)} {...props} />;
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

const DOT_VARIANTS: Record<BadgeVariant, string> = {
  neutral: 'bg-fg-subtle',
  primary: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  destructive: 'bg-destructive',
  info: 'bg-info',
};

export function Badge({
  variant = 'neutral',
  dot = false,
  className,
  children,
  ...props
}: HTMLAttributes<HTMLSpanElement> & { variant?: BadgeVariant; dot?: boolean }): ReactNode {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-[-0.005em] whitespace-nowrap',
        BADGE_VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {dot ? <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', DOT_VARIANTS[variant])} aria-hidden="true" /> : null}
      {children}
    </span>
  );
}

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>): ReactNode {
  return (
    <div
      className={cn('rounded-xl border border-border bg-surface shadow-[var(--shadow-sm)]', className)}
      {...props}
    />
  );
}

export function Skeleton({ className, ...props }: HTMLAttributes<HTMLDivElement>): ReactNode {
  return <div className={cn('animate-pulse rounded-lg bg-surface-subtle', className)} {...props} />;
}
