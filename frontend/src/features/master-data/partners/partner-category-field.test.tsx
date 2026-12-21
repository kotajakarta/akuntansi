import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth.store';
import { useLocaleStore } from '@/stores/locale.store';
import { PartnerCategoryOptions } from './partner-category-field';
import CustomersPage from './customers/pages/customers-page';

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

const page = (data: unknown[]) => ({ success: true, message: 'OK', data, meta: { page: 1, limit: 100, total: data.length, totalPages: 1 } });

const categories = [
  { id: 'c-active', type: 'CUSTOMER', code: 'RTL', name: 'Retail', description: null, isActive: true },
  { id: 'c-off', type: 'CUSTOMER', code: 'OLD', name: 'Lama', description: null, isActive: false },
];

function wrap(children: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('kategori partner di halaman customer/supplier', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const urls = (): string[] => fetchMock.mock.calls.map(([input]) => String(input));

  beforeEach(() => {
    useLocaleStore.getState().setLocale('id');
    useAuthStore.getState().setSession('tok', { id: 'u1', username: 'u', fullName: 'User', roles: ['SALES'] });
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/partner-categories')) return json(page(categories));
      return json(page([]));
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opsi form hanya menampilkan kategori aktif dari tipe yang diminta', async () => {
    render(
      wrap(
        <select aria-label="Kategori">
          <PartnerCategoryOptions type="CUSTOMER" />
        </select>,
      ),
    );
    expect(await screen.findByRole('option', { name: 'RTL — Retail' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'OLD — Lama' })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: /tanpa kategori/i })).toBeInTheDocument();
    expect(urls().some((u) => u.includes('/partner-categories') && u.includes('type=CUSTOMER'))).toBe(true);
  });

  it('kategori nonaktif yang sedang terpasang tetap muncul saat edit', async () => {
    render(
      wrap(
        <select aria-label="Kategori">
          <PartnerCategoryOptions type="CUSTOMER" keepId="c-off" />
        </select>,
      ),
    );
    expect(await screen.findByRole('option', { name: /OLD — Lama/ })).toBeInTheDocument();
  });

  it('filter Kategori di toolbar mengirim partnerCategoryId ke /customers', async () => {
    render(wrap(<CustomersPage />));
    const filter = await screen.findByRole('combobox', { name: /filter kategori/i });
    await screen.findByRole('option', { name: 'Retail' });
    await userEvent.selectOptions(filter, 'c-active');
    await waitFor(() =>
      expect(urls().some((u) => u.includes('/customers?') && u.includes('partnerCategoryId=c-active'))).toBe(true),
    );
  });
});
