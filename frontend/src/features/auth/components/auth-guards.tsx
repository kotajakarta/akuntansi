import { useEffect, type ReactNode } from 'react';
import { ShieldAlert } from 'lucide-react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { EmptyState } from '@/components/shared/shared';
import { Skeleton } from '@/components/ui/primitives';
import { refreshAccessToken } from '@/lib/api-client';
import { useT } from '@/lib/i18n/translations';
import { hasPermission, type Permission } from '@/lib/permissions';
import { useAuthStore } from '@/stores/auth.store';

export function AuthBootstrap({ children }: { children: ReactNode }): ReactNode {
  const hydrated = useAuthStore((s) => s.hydrated);

  useEffect(() => {
    if (!hydrated) {
      void refreshAccessToken();
    }
  }, [hydrated]);

  if (!hydrated) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg p-6">
        <div className="w-full max-w-sm space-y-3">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-24 w-full" />
        </div>
      </div>
    );
  }
  return children;
}

export function ProtectedRoute(): ReactNode {
  const accessToken = useAuthStore((s) => s.accessToken);
  const location = useLocation();
  if (!accessToken) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  return <Outlet />;
}

export function PermissionRoute({ permission, children }: { permission: Permission; children: ReactNode }): ReactNode {
  const { bi } = useT();
  const roles = useAuthStore((s) => s.user?.roles);
  if (!hasPermission(roles, permission)) {
    return (
      <EmptyState
        icon={<ShieldAlert className="h-5 w-5 text-warning" aria-hidden="true" />}
        title={bi('Akses terbatas', 'Restricted access')}
        description={bi('Peran akun Anda tidak memiliki izin untuk membuka halaman ini.', 'Your account role does not have permission to open this page.')}
      />
    );
  }
  return children;
}
