import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth.store';
import { AppShell } from './app-shell';

vi.mock('@/lib/api-client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-client')>('@/lib/api-client');
  return {
    ...actual,
    apiGet: vi.fn().mockResolvedValue({ data: { name: 'PT Demo' } }),
    apiPost: vi.fn().mockResolvedValue({ data: null }),
  };
});

function renderShell(initialPath = '/'): void {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route element={<AppShell />}>
            <Route path="/" element={<div>Home</div>} />
            <Route path="/master/products" element={<div>Produk Page</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AppShell sidebar collapsible groups', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useAuthStore.setState({
      user: { id: 'u-1', username: 'admin', fullName: 'Admin', roles: ['SUPER_ADMIN'] },
      accessToken: 'tok',
    });
  });

  it('dapat menutup (collapse) dan membuka (expand) kategori menu sidebar', async () => {
    const user = userEvent.setup();
    renderShell('/');

    const masterBtn = screen.getByRole('button', { name: /Master Data/i });
    expect(masterBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Produk' })).toBeInTheDocument();

    await user.click(masterBtn);
    expect(masterBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: 'Produk' })).not.toBeInTheDocument();

    await user.click(masterBtn);
    expect(masterBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Produk' })).toBeInTheDocument();
  });

  it('otomatis membuka grup kategori bila berisi route yang sedang aktif', () => {
    window.localStorage.setItem('mini-erp:sidebar-collapsed-groups', JSON.stringify({ 'Master Data': true }));
    renderShell('/master/products');

    const masterBtn = screen.getByRole('button', { name: /Master Data/i });
    expect(masterBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('link', { name: 'Produk' })).toBeInTheDocument();
  });
});
