import type { ReactNode } from 'react';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, RotateCcw } from 'lucide-react';
import { EmptyState, ErrorState } from '@/components/shared/shared';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/primitives';
import type { PageMeta } from '@/lib/api-client';
import { useT } from '@/lib/i18n/translations';
import { cn } from '@/lib/utils';

export type DataTableProps<TData> = {
  columns: ColumnDef<TData, unknown>[];
  data: TData[];
  label: string;
  isLoading?: boolean;
  error?: Error | null;
  onRetry?: () => void;
  meta?: PageMeta;
  onPageChange?: (page: number) => void;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  onSortChange?: (field: string) => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  hasActiveFilter?: boolean;
  onResetFilter?: () => void;
};

export function DataTable<TData>({
  columns,
  data,
  label,
  isLoading = false,
  error = null,
  onRetry,
  meta,
  onPageChange,
  sortBy,
  sortOrder,
  onSortChange,
  emptyTitle,
  emptyDescription,
  emptyAction,
  hasActiveFilter = false,
  onResetFilter,
}: DataTableProps<TData>): ReactNode {
  const { t } = useT();
  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
  });

  if (error) {
    return <ErrorState message={error.message || t('common.errorGeneric')} onRetry={onRetry} />;
  }

  if (!isLoading && data.length === 0) {
    if (hasActiveFilter) {
      return (
        <EmptyState
          title={t('common.noMatchTitle')}
          description={t('common.noMatchDesc')}
          action={
            onResetFilter ? (
              <Button variant="outline" size="sm" onClick={onResetFilter}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                {t('common.resetFilter')}
              </Button>
            ) : undefined
          }
        />
      );
    }
    return (
      <EmptyState
        title={emptyTitle ?? t('common.emptyTitle')}
        description={emptyDescription ?? t('common.emptyDesc')}
        action={emptyAction}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div tabIndex={0} role="region" aria-label={label} className="table-wrapper">
        <table className="text-left text-[13px]">
          <thead className="bg-surface-subtle/75 text-[11px] font-semibold uppercase tracking-[0.05em] text-fg-subtle">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const colMeta = header.column.columnDef.meta as { sortKey?: string; align?: 'left' | 'right' } | undefined;
                  const sortKey = colMeta?.sortKey;
                  const isSorted = sortKey && sortBy === sortKey;
                  const alignRight = colMeta?.align === 'right';
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      className={cn(
                        'border-b border-border px-4 py-2.5 whitespace-nowrap',
                        alignRight && 'text-right',
                      )}
                    >
                      {header.isPlaceholder ? null : sortKey && onSortChange ? (
                        <button
                          type="button"
                          onClick={() => onSortChange(sortKey)}
                          className={cn(
                            'inline-flex items-center gap-1 font-semibold uppercase tracking-[0.05em] hover:text-fg focus-visible:outline-none focus-visible:underline cursor-pointer',
                            alignRight && 'flex-row-reverse',
                          )}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          {isSorted ? (
                            sortOrder === 'asc' ? (
                              <ArrowUp className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                            ) : (
                              <ArrowDown className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                            )
                          ) : (
                            <ArrowUpDown className="h-3.5 w-3.5 opacity-40" aria-hidden="true" />
                          )}
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-border/70 bg-surface">
            {isLoading
              ? Array.from({ length: 6 }).map((_, idx) => (
                  <tr key={idx} data-testid="table-skeleton-row">
                    {columns.map((_col, cIdx) => (
                      <td key={cIdx} className="px-4 py-3">
                        <Skeleton className="h-4 w-full max-w-[160px]" />
                      </td>
                    ))}
                  </tr>
                ))
              : table.getRowModel().rows.map((row) => (
                  <tr key={row.id} className="transition-colors duration-100 hover:bg-surface-subtle/60">
                    {row.getVisibleCells().map((cell) => {
                      const colMeta = cell.column.columnDef.meta as { align?: 'left' | 'right' } | undefined;
                      return (
                        <td
                          key={cell.id}
                          className={cn(
                            'px-4 py-3 align-middle text-fg',
                            colMeta?.align === 'right' && 'text-right tabular-nums',
                          )}
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      );
                    })}
                  </tr>
                ))}
          </tbody>
        </table>
      </div>

      {meta && onPageChange ? (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-fg-muted">
          <span className="tabular-nums">
            {t('table.pageInfo')} <strong className="font-semibold text-fg">{meta.page}</strong> {t('table.of')}{' '}
            <strong className="font-semibold text-fg">{Math.max(1, meta.totalPages)}</strong> · {meta.total}{' '}
            {t('table.records')}
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              disabled={meta.page <= 1 || isLoading}
              onClick={() => onPageChange(meta.page - 1)}
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              {t('table.prev')}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={meta.page >= meta.totalPages || isLoading}
              onClick={() => onPageChange(meta.page + 1)}
            >
              {t('table.next')}
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
