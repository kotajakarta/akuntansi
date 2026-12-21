import { useQuery } from '@tanstack/react-query';
import { apiList } from '@/lib/api-client';
import type { PartnerCategoryItem, PartnerType } from './pages/partner-categories-page';

/** Semua kategori partner (aktif & nonaktif) untuk satu tipe; dipakai sebagai opsi form, filter, dan laporan. */
export function usePartnerCategories(type: PartnerType): { data: PartnerCategoryItem[]; isLoading: boolean } {
  const query = useQuery({
    queryKey: ['partner-categories', 'options', type],
    queryFn: () => apiList<PartnerCategoryItem>('/partner-categories', { type, limit: 100, sortBy: 'name', sortOrder: 'asc' }),
    staleTime: 60_000,
  });
  return { data: query.data?.items ?? [], isLoading: query.isLoading };
}
