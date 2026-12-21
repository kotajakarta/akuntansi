import { useEffect, useState, type ReactNode } from 'react';
import {
  ChevronDown,
  ChevronRight,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Sun,
  X,
} from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ModalDialog } from '@/components/ui/modal-dialog';
import { apiGet, apiPost } from '@/lib/api-client';
import { useT } from '@/lib/i18n/translations';
import { hasPermission } from '@/lib/permissions';
import { getRenderedScheme, subscribeThemeSync, toggleColorScheme, type ColorScheme } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth.store';
import { NAV_GROUPS, ROUTE_LABEL_KEYS } from './nav-config';

type CompanyBrief = { name: string };

const COLLAPSED_GROUPS_KEY = 'mini-erp:sidebar-collapsed-groups';

function loadCollapsedGroups(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(COLLAPSED_GROUPS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'boolean') out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function saveCollapsedGroups(next: Record<string, boolean>): void {
  try {
    window.localStorage.setItem(COLLAPSED_GROUPS_KEY, JSON.stringify(next));
  } catch {
    // Abaikan jika storage tidak tersedia
  }
}

export function AppShell(): ReactNode {
  const { t, bi, locale, setLocale } = useT();
  const [collapsed, setCollapsed] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(() => loadCollapsedGroups());
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [scheme, setScheme] = useState<ColorScheme>(() => getRenderedScheme());

  const user = useAuthStore((s) => s.user);
  const clearSession = useAuthStore((s) => s.clearSession);
  const location = useLocation();
  const navigate = useNavigate();

  const companyQuery = useQuery({
    queryKey: ['settings', 'company'],
    queryFn: async () => (await apiGet<CompanyBrief>('/settings/company')).data,
    staleTime: 5 * 60_000,
    retry: false,
  });

  useEffect(() => subscribeThemeSync(setScheme), []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    setMobileOpen(false);
    const activeGroup = NAV_GROUPS.find((group) =>
      group.items.some((item) =>
        item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to),
      ),
    );
    if (activeGroup) {
      const title = t(activeGroup.titleKey);
      setCollapsedGroups((prev) => {
        if (!prev[activeGroup.titleKey] && !prev[title]) return prev;
        const next = { ...prev, [activeGroup.titleKey]: false, [title]: false };
        saveCollapsedGroups(next);
        return next;
      });
    }
  }, [location.pathname, locale]);

  const toggleGroup = (key: string, title: string): void => {
    setCollapsedGroups((prev) => {
      const current = Boolean(prev[key] ?? prev[title]);
      const next = { ...prev, [key]: !current, [title]: !current };
      saveCollapsedGroups(next);
      return next;
    });
  };

  const visibleGroups = NAV_GROUPS.map((group) => ({
    ...group,
    title: t(group.titleKey),
    items: group.items
      .filter((item) => !item.permission || hasPermission(user?.roles, item.permission))
      .map((item) => ({ ...item, label: t(item.labelKey) })),
  })).filter((g) => g.items.length > 0);

  const flatItems = visibleGroups.flatMap((g) => g.items.map((item) => ({ ...item, group: g.title })));
  const filteredPalette = paletteQuery.trim()
    ? flatItems.filter(
        (i) =>
          i.label.toLowerCase().includes(paletteQuery.trim().toLowerCase()) ||
          i.group.toLowerCase().includes(paletteQuery.trim().toLowerCase()),
      )
    : flatItems;

  const routeKey = ROUTE_LABEL_KEYS[location.pathname];
  const currentLabel = routeKey ? t(routeKey) : t('shell.page');
  const companyName = companyQuery.data?.name ?? 'Mini-ERP';
  const userInitials = (user?.fullName ?? 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() ?? '')
    .join('');

  const handleLogout = async (): Promise<void> => {
    try {
      await apiPost('/auth/logout', undefined, { skipAuthRefresh: true });
    } catch {
      // Tetap bersihkan sesi lokal walau server gagal
    } finally {
      clearSession();
      navigate('/login', { replace: true });
    }
  };

  const renderSidebarNav = (isCompact: boolean): ReactNode => (
    <div className="flex h-full flex-col bg-sidebar">
      <div className="flex h-14 items-center justify-between border-b border-border/80 px-3.5">
        <Link to="/" className="flex min-w-0 items-center gap-2.5 font-semibold text-fg">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-[#635bff] to-[#4f46e5] text-[11px] font-bold tracking-tight text-white shadow-[0_2px_6px_rgb(99_91_255/0.35)]">
            ERP
          </div>
          {!isCompact ? (
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold tracking-[-0.01em] text-fg">{companyName}</p>
              <p className="truncate text-[10px] font-medium text-fg-subtle">Enterprise Suite</p>
            </div>
          ) : null}
        </Link>
        {!isCompact ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setCollapsed(true)}
            aria-label={t('shell.collapseSidebar')}
            className="hidden h-7 w-7 text-fg-subtle hover:text-fg lg:inline-flex"
          >
            <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
          </Button>
        ) : null}
      </div>

      <nav aria-label={t('shell.mainNav')} className="flex-1 space-y-3.5 overflow-y-auto px-2.5 py-4">
        {visibleGroups.map((group) => {
          const isGroupCollapsed = Boolean(collapsedGroups[group.titleKey] ?? collapsedGroups[group.title]);
          const hasActiveItem = group.items.some((item) =>
            item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to),
          );
          const listId = `nav-group-${group.titleKey.replace(/[^a-z0-9]+/gi, '-')}`;
          return (
            <div key={group.titleKey}>
              {!isCompact ? (
                <button
                  type="button"
                  onClick={() => toggleGroup(group.titleKey, group.title)}
                  aria-expanded={!isGroupCollapsed}
                  aria-controls={listId}
                  className={cn(
                    'mb-1 flex w-full items-center justify-between rounded-md px-2.5 py-1 text-left text-[10.5px] font-semibold uppercase tracking-[0.06em] transition-colors cursor-pointer',
                    'hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    hasActiveItem && isGroupCollapsed ? 'text-primary' : 'text-fg-subtle',
                  )}
                >
                  <span className="truncate">{group.title}</span>
                  <ChevronDown
                    className={cn(
                      'h-3.5 w-3.5 shrink-0 transition-transform duration-150',
                      isGroupCollapsed && '-rotate-90',
                    )}
                    aria-hidden="true"
                  />
                </button>
              ) : null}
              {isCompact || !isGroupCollapsed ? (
                <ul id={listId} className="space-y-0.5">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <li key={item.to}>
                        <NavLink
                          to={item.to}
                          end={item.to === '/'}
                          title={isCompact ? item.label : undefined}
                          className={({ isActive }) =>
                            cn(
                              'relative flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-[13px] font-medium transition-all duration-150',
                              'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                              isActive
                                ? 'bg-surface text-primary font-semibold shadow-[var(--shadow-xs)] ring-1 ring-border/80 before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[3px] before:rounded-full before:bg-primary'
                                : 'text-fg-muted hover:bg-surface-hover/80 hover:text-fg',
                              isCompact && 'justify-center px-0 py-2 before:hidden',
                            )
                          }
                        >
                          <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                          {!isCompact ? <span className="truncate">{item.label}</span> : null}
                        </NavLink>
                      </li>
                    );
                  })}
                </ul>
              ) : null}
            </div>
          );
        })}
      </nav>

      <div className="border-t border-border/80 p-2.5">
        {isCompact ? (
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setCollapsed(false)}
            aria-label={t('shell.expandSidebar')}
            className="mx-auto flex h-9 w-9"
          >
            <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
          </Button>
        ) : (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-surface px-2.5 py-2 shadow-[var(--shadow-xs)]">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary-muted text-[11px] font-semibold text-primary">
                {userInitials || 'U'}
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-fg">{user?.fullName ?? t('shell.userFallback')}</p>
                <p className="truncate text-[10.5px] text-fg-subtle">{user?.roles.join(', ')}</p>
              </div>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={handleLogout}
              aria-label={t('shell.signOut')}
              title={t('shell.signOut')}
              className="h-7 w-7 shrink-0 text-fg-subtle hover:text-destructive"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-dvh bg-bg text-fg">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          'hidden shrink-0 border-r border-border/80 bg-sidebar transition-[width] duration-150 lg:block',
          collapsed ? 'w-16' : 'w-64',
        )}
      >
        <div className="sticky top-0 h-dvh">{renderSidebarNav(collapsed)}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-[#0a2540]/40 backdrop-blur-[2px]" onClick={() => setMobileOpen(false)} aria-hidden="true" />
          <aside className="relative z-50 w-64 max-w-[85vw] border-r border-border bg-sidebar shadow-xl">
            <div className="absolute right-2 top-3 z-10">
              <Button variant="ghost" size="icon" onClick={() => setMobileOpen(false)} aria-label={bi('Tutup menu', 'Close menu')}>
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
            {renderSidebarNav(false)}
          </aside>
        </div>
      ) : null}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-border/80 bg-surface/85 px-4 backdrop-blur-md lg:px-6">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setMobileOpen(true)}
              aria-label={bi('Buka navigasi', 'Open navigation')}
              className="lg:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </Button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[13px] text-fg-muted">
              <Link to="/" className="transition-colors hover:text-fg">
                {t('shell.home')}
              </Link>
              {location.pathname !== '/' ? (
                <>
                  <ChevronRight className="h-3.5 w-3.5 text-fg-subtle" aria-hidden="true" />
                  <span className="truncate font-semibold text-fg">{currentLabel}</span>
                </>
              ) : null}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setPaletteQuery('');
                setPaletteOpen(true);
              }}
              className="hidden h-8 items-center gap-3 rounded-lg border border-border bg-surface-subtle/70 px-3 text-xs text-fg-subtle shadow-[var(--shadow-xs)] transition-all hover:border-border-strong hover:bg-surface hover:text-fg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring sm:inline-flex cursor-pointer"
              aria-label={`${t('shell.quickSearch')} (Ctrl+K)`}
            >
              <span className="inline-flex items-center gap-1.5">
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t('shell.searchMenu')}</span>
              </span>
              <kbd className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] font-medium text-fg-subtle shadow-[0_1px_0_var(--border)]">
                Ctrl K
              </kbd>
            </button>
            <div
              role="group"
              aria-label={t('shell.switchLanguage')}
              className="inline-flex h-8 items-center rounded-lg border border-border bg-surface-subtle/80 p-0.5 text-[11px] font-semibold"
            >
              <button
                type="button"
                onClick={() => setLocale('id')}
                aria-pressed={locale === 'id'}
                className={cn(
                  'rounded-md px-2 py-1 transition-all cursor-pointer',
                  locale === 'id' ? 'bg-surface text-primary shadow-[var(--shadow-xs)]' : 'text-fg-subtle hover:text-fg',
                )}
              >
                ID
              </button>
              <button
                type="button"
                onClick={() => setLocale('en')}
                aria-pressed={locale === 'en'}
                className={cn(
                  'rounded-md px-2 py-1 transition-all cursor-pointer',
                  locale === 'en' ? 'bg-surface text-primary shadow-[var(--shadow-xs)]' : 'text-fg-subtle hover:text-fg',
                )}
              >
                EN
              </button>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setScheme(toggleColorScheme())}
              aria-label={scheme === 'dark' ? t('shell.switchToLight') : t('shell.switchToDark')}
              title={scheme === 'dark' ? t('shell.lightTheme') : t('shell.darkTheme')}
            >
              {scheme === 'dark' ? <Sun className="h-4 w-4" aria-hidden="true" /> : <Moon className="h-4 w-4" aria-hidden="true" />}
            </Button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 lg:p-7">
          <Outlet />
        </main>
      </div>

      {/* Command Palette */}
      <ModalDialog
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        title={t('shell.quickSearch')}
        description={t('shell.quickSearchDesc')}
        size="sm"
      >
        <div className="space-y-3">
          <Input
            autoFocus
            value={paletteQuery}
            onChange={(e) => setPaletteQuery(e.target.value)}
            placeholder={t('shell.quickSearchPlaceholder')}
            aria-label={t('shell.searchMenu')}
          />
          <ul className="max-h-72 divide-y divide-border overflow-y-auto rounded-md border border-border">
            {filteredPalette.length === 0 ? (
              <li className="px-3 py-6 text-center text-xs text-fg-muted">{t('shell.menuNotFound')}</li>
            ) : (
              filteredPalette.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <button
                      type="button"
                      onClick={() => {
                        setPaletteOpen(false);
                        navigate(item.to);
                      }}
                      className="flex w-full items-center justify-between px-3 py-2.5 text-left text-sm hover:bg-surface-hover cursor-pointer"
                    >
                      <span className="flex items-center gap-2 font-medium text-fg">
                        <Icon className="h-4 w-4 text-fg-muted" aria-hidden="true" />
                        {item.label}
                      </span>
                      <span className="text-xs text-fg-subtle">{item.group}</span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      </ModalDialog>
    </div>
  );
}
