import { useEffect, useState, type ReactNode } from 'react';
import { RotateCcw, Search, X } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useT } from '@/lib/i18n/translations';
import { useDebouncedValue } from '@/lib/utils';

export type ListParams = {
  page: number;
  limit: number;
  search: string;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  get: (key: string) => string;
  setParam: (key: string, value: string | null) => void;
  setPage: (page: number) => void;
  toggleSort: (field: string) => void;
  resetAll: () => void;
  hasActiveFilter: boolean;
};

/** Sinkronisasi filter, pencarian, sort, dan pagination dengan URL query string. */
export function useListParams(defaults: { sortBy?: string; sortOrder?: 'asc' | 'desc'; limit?: number } = {}): ListParams {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);
  const limit = Number(params.get('limit') ?? String(defaults.limit ?? 20)) || 20;
  const search = params.get('search') ?? '';
  const sortBy = params.get('sortBy') ?? defaults.sortBy ?? '';
  const rawOrder = params.get('sortOrder');
  const sortOrder: 'asc' | 'desc' = rawOrder === 'asc' || rawOrder === 'desc' ? rawOrder : (defaults.sortOrder ?? 'asc');

  const setParam = (key: string, value: string | null): void => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value === null || value === '') {
          next.delete(key);
        } else {
          next.set(key, value);
        }
        if (key !== 'page') next.delete('page');
        return next;
      },
      { replace: true },
    );
  };

  const setPage = (nextPage: number): void => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (nextPage <= 1) next.delete('page');
        else next.set('page', String(nextPage));
        return next;
      },
      { replace: true },
    );
  };

  const toggleSort = (field: string): void => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        const currentField = next.get('sortBy') ?? defaults.sortBy ?? '';
        const currentOrder = next.get('sortOrder') ?? defaults.sortOrder ?? 'asc';
        const nextOrder = currentField === field && currentOrder === 'asc' ? 'desc' : 'asc';
        next.set('sortBy', field);
        next.set('sortOrder', nextOrder);
        next.delete('page');
        return next;
      },
      { replace: true },
    );
  };

  const resetAll = (): void => {
    setParams({}, { replace: true });
  };

  let hasActiveFilter = false;
  for (const [k, v] of params.entries()) {
    if (k !== 'page' && k !== 'limit' && k !== 'sortBy' && k !== 'sortOrder' && v !== '') {
      hasActiveFilter = true;
      break;
    }
  }

  return {
    page,
    limit,
    search,
    sortBy,
    sortOrder,
    get: (key: string) => params.get(key) ?? '',
    setParam,
    setPage,
    toggleSort,
    resetAll,
    hasActiveFilter,
  };
}

export function DataTableToolbar({
  searchValue,
  onSearchChange,
  searchPlaceholder,
  hasActiveFilter,
  onReset,
  children,
}: {
  searchValue: string;
  onSearchChange: (val: string) => void;
  searchPlaceholder?: string;
  hasActiveFilter?: boolean;
  onReset?: () => void;
  children?: ReactNode;
}): ReactNode {
  const { t } = useT();
  const placeholder = searchPlaceholder ?? t('common.search');
  const [local, setLocal] = useState(searchValue);
  const debounced = useDebouncedValue(local, 300);

  useEffect(() => {
    setLocal(searchValue);
  }, [searchValue]);

  useEffect(() => {
    if (debounced !== searchValue) {
      onSearchChange(debounced);
    }
  }, [debounced, onSearchChange, searchValue]);

  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-border bg-surface p-2.5 shadow-[var(--shadow-xs)]">
      <div className="relative min-w-[220px] flex-1 max-w-sm">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-fg-subtle" aria-hidden="true" />
        <Input
          type="search"
          value={local}
          onChange={(e) => setLocal(e.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
          enterKeyHint="search"
          className="pl-9 pr-8"
        />
        {local ? (
          <button
            type="button"
            onClick={() => {
              setLocal('');
              onSearchChange('');
            }}
            aria-label={t('table.clearSearch')}
            className="absolute right-2.5 top-2.5 rounded p-0.5 text-fg-subtle transition-colors hover:text-fg cursor-pointer"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      {children}
      {hasActiveFilter && onReset ? (
        <Button variant="ghost" size="sm" onClick={onReset} className="ml-auto text-fg-subtle hover:text-fg">
          <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          {t('common.reset')}
        </Button>
      ) : null}
    </div>
  );
}
