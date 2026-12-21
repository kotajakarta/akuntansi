import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth.store';
import { useLocaleStore } from '@/stores/locale.store';
import ReportsPage from './pages/reports-page';

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('ReportsPage — filter kategori partner', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const urls = (): string[] => fetchMock.mock.calls.map(([input]) => String(input));

  beforeEach(() => {
    useLocaleStore.getState().setLocale('id');
    useAuthStore.getState().setSession('tok', { id: 'u1', username: 'u', fullName: 'User', roles: ['SALES'] });
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }));
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/partner-categories')) {
        const type = url.includes('type=SUPPLIER') ? 'SUPPLIER' : 'CUSTOMER';
        return json({
          success: true,
          message: 'OK',
          data: [{ id: `pc-${type}`, type, code: type, name: `Kat ${type}`, description: null, isActive: true }],
          meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
        });
      }
      if (url.includes('.csv')) return new Response('Nomor\n', { status: 200, headers: { 'Content-Type': 'text/csv' } });
      return json({ success: true, message: 'OK', data: null });
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('memilih kategori customer lalu unduh penjualan mengirim partnerCategoryId', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter>
          <ReportsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const select = await screen.findByRole('combobox', { name: /kategori customer/i });
    await screen.findByRole('option', { name: 'Kat CUSTOMER' });
    await userEvent.selectOptions(select, 'pc-CUSTOMER');
    await userEvent.click(screen.getByRole('button', { name: /penjualan/i }));
    await waitFor(() =>
      expect(urls().some((u) => u.includes('exports/sales.csv?') && u.includes('partnerCategoryId=pc-CUSTOMER'))).toBe(true),
    );
  });
});
