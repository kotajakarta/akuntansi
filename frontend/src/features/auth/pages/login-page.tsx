import { useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Eye, EyeOff } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, Label } from '@/components/ui/primitives';
import { ApiError, apiPost } from '@/lib/api-client';
import { useAuthStore, type AuthUser } from '@/stores/auth.store';

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username wajib diisi'),
  password: z.string().min(1, 'Password wajib diisi'),
});

type LoginFormValues = z.infer<typeof loginSchema>;
type LoginPayload = { accessToken: string; expiresIn: number; user: AuthUser };

export function LoginPage(): ReactNode {
  const [showPassword, setShowPassword] = useState(false);
  const accessToken = useAuthStore((s) => s.accessToken);
  const setSession = useAuthStore((s) => s.setSession);
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { username: '', password: '' },
  });

  const loginMutation = useMutation({
    mutationFn: async (values: LoginFormValues) =>
      (await apiPost<LoginPayload>('/auth/login', values, { skipAuthRefresh: true })).data,
    onSuccess: (data) => {
      setSession(data.accessToken, data.user);
      navigate(from, { replace: true });
    },
  });

  if (accessToken) {
    return <Navigate to={from} replace />;
  }

  const errorMessage =
    loginMutation.error instanceof ApiError
      ? loginMutation.error.message
      : loginMutation.error
        ? 'Gagal terhubung ke server. Coba lagi.'
        : null;

  return (
    <div className="flex min-h-dvh items-center justify-center bg-bg px-4 py-10">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-md bg-primary text-sm font-bold text-primary-fg">
            ERP
          </div>
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-fg">Masuk ke Mini-ERP</h1>
          <p className="mt-1 text-sm text-fg-muted">Gunakan akun perusahaan Anda untuk melanjutkan</p>
        </div>

        <Card className="p-6">
          <form onSubmit={handleSubmit((v) => loginMutation.mutate(v))} className="space-y-4">
            {errorMessage ? (
              <div
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive-muted px-3 py-2 text-xs text-destructive"
              >
                {errorMessage}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="username" className="block">
                Username
              </Label>
              <Input
                id="username"
                type="text"
                autoComplete="username"
                spellCheck={false}
                autoCapitalize="none"
                autoCorrect="off"
                enterKeyHint="next"
                required
                placeholder="superadmin"
                {...register('username')}
              />
              {errors.username ? (
                <p className="text-xs text-destructive" role="alert">
                  {errors.username.message}
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="current-password" className="block">
                Password
              </Label>
              <div className="relative">
                <Input
                  id="current-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  enterKeyHint="done"
                  required
                  className="pr-10"
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  className="absolute right-2 top-2 rounded p-1 text-fg-muted hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </button>
              </div>
              {errors.password ? (
                <p className="text-xs text-destructive" role="alert">
                  {errors.password.message}
                </p>
              ) : null}
            </div>

            <Button type="submit" loading={loginMutation.isPending} className="w-full">
              Masuk
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}
