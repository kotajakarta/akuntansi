import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '@/lib/permissions';
import { useAuthStore } from '@/stores/auth.store';
import { useLocaleStore } from '@/stores/locale.store';
import PartnerCategoriesPage from './pages/partner-categories-page';

function renderWithRoles(roles: Role[]) {
  useAuthStore.getState().setSession('tok', { id: 'u1', username: 'u', fullName: 'User', roles });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <PartnerCategoriesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

describe('PartnerCategoriesPage', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    useLocaleStore.getState().setLocale('id');
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      const type = url.includes('type=SUPPLIER') ? 'SUPPLIER' : 'CUSTOMER';
      return json({
        success: true,
        message: 'OK',
        data: [{ id: `pc-${type}`, type, code: `${type}-01`, name: `Kat ${type}`, description: null, isActive: true }],
        meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
      });
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const urls = (): string[] => fetchMock.mock.calls.map(([input]) => String(input));

  it('menampilkan tab Customer & Supplier dan default memuat tipe CUSTOMER', async () => {
    renderWithRoles(['MANAGER']);
    expect(screen.getByRole('tab', { name: 'Customer' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Supplier' })).toHaveAttribute('aria-selected', 'false');
    expect(await screen.findByText('CUSTOMER-01')).toBeInTheDocument();
    expect(urls().some((u) => u.includes('/partner-categories') && u.includes('type=CUSTOMER'))).toBe(true);
  });

  it('klik tab Supplier memuat tipe SUPPLIER', async () => {
    renderWithRoles(['MANAGER']);
    await screen.findByText('CUSTOMER-01');
    await userEvent.click(screen.getByRole('tab', { name: 'Supplier' }));
    expect(await screen.findByText('SUPPLIER-01')).toBeInTheDocument();
    await waitFor(() => expect(urls().some((u) => u.includes('type=SUPPLIER'))).toBe(true));
  });

  it('tombol Tambah hanya untuk role dengan master.manage', async () => {
    const { unmount } = renderWithRoles(['MANAGER']);
    await screen.findByText('CUSTOMER-01');
    expect(screen.getByRole('button', { name: /tambah kategori partner/i })).toBeInTheDocument();
    unmount();
    renderWithRoles(['SALES']);
    await screen.findByText('CUSTOMER-01');
    expect(screen.queryByRole('button', { name: /tambah kategori partner/i })).not.toBeInTheDocument();
  });
});
