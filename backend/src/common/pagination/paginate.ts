export type PageMeta = { page: number; limit: number; total: number; totalPages: number };

export type Paginated<T> = { items: T[]; meta: PageMeta };

export function toPageMeta(page: number, limit: number, total: number): PageMeta {
  return { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}

export function isPaginated(value: unknown): value is Paginated<unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return Array.isArray(candidate.items) && typeof candidate.meta === 'object' && candidate.meta !== null;
}
