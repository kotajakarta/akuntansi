import type { ReactNode } from 'react';
import { AlertCircle, Inbox, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge, Label } from '@/components/ui/primitives';
import { hasPermission, type Permission } from '@/lib/permissions';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth.store';

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
}): ReactNode {
  return (
    <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-border bg-surface px-6 py-12 text-center">
      <div className="flex h-10 w-10 items-center justify-center rounded-md bg-surface-subtle text-fg-muted">
        {icon ?? <Inbox className="h-5 w-5" aria-hidden="true" />}
      </div>
      <h2 className="mt-3 text-sm font-semibold text-fg">{title}</h2>
      {description ? <p className="mt-1 max-w-sm text-xs text-fg-muted">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  message = 'Terjadi kesalahan saat memuat data.',
  onRetry,
}: {
  message?: string;
  onRetry?: () => void;
}): ReactNode {
  return (
    <div className="flex flex-col items-center justify-center rounded-md border border-destructive/30 bg-destructive-muted/40 px-6 py-10 text-center">
      <AlertCircle className="h-6 w-6 text-destructive" aria-hidden="true" />
      <p className="mt-2 text-sm font-medium text-fg">{message}</p>
      {onRetry ? (
        <Button variant="outline" size="sm" onClick={onRetry} className="mt-3">
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Coba lagi
        </Button>
      ) : null}
    </div>
  );
}

export function ActiveBadge({ active }: { active: boolean }): ReactNode {
  return <Badge variant={active ? 'success' : 'neutral'}>{active ? 'Aktif' : 'Nonaktif'}</Badge>;
}

export function PermissionGate({
  permission,
  fallback = null,
  children,
}: {
  permission: Permission;
  fallback?: ReactNode;
  children: ReactNode;
}): ReactNode {
  const roles = useAuthStore((s) => s.user?.roles);
  if (!hasPermission(roles, permission)) return fallback;
  return children;
}

export function FormField({
  id,
  label,
  required,
  hint,
  error,
  className,
  children,
}: {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  className?: string;
  children: ReactNode;
}): ReactNode {
  return (
    <div className={cn('space-y-1.5', className)}>
      <Label htmlFor={id} className="block">
        {label}
        {required ? <span className="ml-0.5 text-destructive">*</span> : null}
      </Label>
      {children}
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-fg-subtle">{hint}</p>
      ) : null}
    </div>
  );
}
