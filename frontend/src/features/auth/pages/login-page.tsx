import { useMemo, useState, type ReactNode } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { CheckCircle2, Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, Label } from '@/components/ui/primitives';
import { ApiError, apiPost } from '@/lib/api-client';
import { useT } from '@/lib/i18n/translations';
import { cn } from '@/lib/utils';
import { useAuthStore, type AuthUser } from '@/stores/auth.store';

type LoginFormValues = { username: string; password: string };
type LoginPayload = { accessToken: string; expiresIn: number; user: AuthUser };

export function LoginPage(): ReactNode {
  const { t, locale, setLocale } = useT();
  const [showPassword, setShowPassword] = useState(false);
  const accessToken = useAuthStore((s) => s.accessToken);
  const setSession = useAuthStore((s) => s.setSession);
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  const loginSchema = useMemo(
    () =>
      z.object({
        username: z.string().trim().min(1, t('auth.usernameRequired')),
        password: z.string().min(1, t('auth.passwordRequired')),
      }),
    [locale],
  );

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
        ? t('auth.serverError')
        : null;

  const highlights = [t('auth.highlight1'), t('auth.highlight2'), t('auth.highlight3')];

  return (
    <div className="relative grid min-h-dvh bg-bg lg:grid-cols-12">
      {/* Language Switcher top-right */}
      <div
        role="group"
        aria-label={t('shell.switchLanguage')}
        className="absolute right-4 top-4 z-10 inline-flex h-8 items-center rounded-lg border border-border bg-surface p-0.5 text-[11px] font-semibold shadow-[var(--shadow-xs)]"
      >
        <button
          type="button"
          onClick={() => setLocale('id')}
          aria-pressed={locale === 'id'}
          className={cn(
            'rounded-md px-2.5 py-1 transition-all cursor-pointer',
            locale === 'id' ? 'bg-primary-muted text-primary' : 'text-fg-subtle hover:text-fg',
          )}
        >
          ID
        </button>
        <button
          type="button"
          onClick={() => setLocale('en')}
          aria-pressed={locale === 'en'}
          className={cn(
            'rounded-md px-2.5 py-1 transition-all cursor-pointer',
            locale === 'en' ? 'bg-primary-muted text-primary' : 'text-fg-subtle hover:text-fg',
          )}
        >
          EN
        </button>
      </div>

      {/* Left Brand Panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-[#0a2540] p-12 text-white lg:col-span-5 lg:flex">
        <div
          className="pointer-events-none absolute -top-24 -left-24 h-96 w-96 rounded-full bg-[#635bff]/25 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -right-24 -bottom-24 h-80 w-80 rounded-full bg-[#00d4ff]/10 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-[#635bff] to-[#4f46e5] text-xs font-bold text-white shadow-[0_4px_14px_rgb(99_91_255/0.45)]">
            ERP
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight">Mini-ERP Enterprise</p>
            <p className="text-[11px] text-slate-400">Inventory · Purchasing · Sales · Accounting</p>
          </div>
        </div>

        <div className="relative space-y-6">
          <h2 className="text-3xl font-semibold leading-tight tracking-[-0.025em]">{t('auth.heroTitle')}</h2>
          <p className="text-sm leading-relaxed text-slate-300">{t('auth.heroDesc')}</p>
          <ul className="space-y-3 pt-2">
            {highlights.map((text) => (
              <li key={text} className="flex items-start gap-2.5 text-[13px] text-slate-200">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#7a73ff]" aria-hidden="true" />
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative flex items-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <span>{t('auth.securityNote')}</span>
        </div>
      </div>

      {/* Right Form Panel */}
      <div className="flex items-center justify-center px-4 py-12 lg:col-span-7">
        <div className="w-full max-w-[400px] space-y-6">
          <div className="space-y-1.5">
            <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-[#635bff] to-[#4f46e5] text-xs font-bold text-white shadow-[0_2px_8px_rgb(99_91_255/0.35)] lg:hidden">
              ERP
            </div>
            <h1 className="text-2xl font-semibold tracking-[-0.02em] text-fg">{t('auth.title')}</h1>
            <p className="text-[13px] text-fg-muted">{t('auth.subtitle')}</p>
          </div>

          <Card className="p-6 sm:p-7">
            <form onSubmit={handleSubmit((v) => loginMutation.mutate(v))} className="space-y-4">
              {errorMessage ? (
                <div
                  role="alert"
                  className="rounded-lg border border-destructive/30 bg-destructive-muted px-3.5 py-2.5 text-xs font-medium text-destructive"
                >
                  {errorMessage}
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="username" className="block">
                  {t('auth.username')}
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
                  className="h-10"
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
                  {t('auth.password')}
                </Label>
                <div className="relative">
                  <Input
                    id="current-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    enterKeyHint="done"
                    required
                    className="h-10 pr-10"
                    {...register('password')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                    className="absolute right-2.5 top-2.5 rounded p-1 text-fg-subtle transition-colors hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring cursor-pointer"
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

              <Button type="submit" loading={loginMutation.isPending} className="h-10 w-full">
                {t('auth.signIn')}
              </Button>
            </form>
          </Card>
        </div>
      </div>
    </div>
  );
}
