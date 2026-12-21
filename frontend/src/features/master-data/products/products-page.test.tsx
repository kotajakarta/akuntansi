import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '@/lib/permissions';
import { useAuthStore } from '@/stores/auth.store';
import ProductsPage from './pages/products-page';

function renderWithRoles(roles: Role[]) {
  useAuthStore.getState().setSession('tok', { id: 'u1', username: 'u', fullName: 'User', roles });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ProductsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ProductsPage', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/products')) {
        return new Response(
          JSON.stringify({
            success: true,
            message: 'OK',
            data: [
              {
                id: 'p1',
                sku: 'SKU-001',
                barcode: '899001',
                name: 'Kertas A4',
                description: null,
                categoryId: null,
                category: null,
                baseUomId: 'u-pcs',
                baseUom: { id: 'u-pcs', code: 'PCS', name: 'Pieces' },
                avgCost: '45000',
                sellPrice: '55000',
                minStock: '10',
                taxable: true,
                isActive: true,
                uoms: [
                  { id: 'pu1', uomId: 'u-pcs', conversionFactor: '1', barcode: null, isDefaultPurchase: true, isDefaultSales: true, uom: { id: 'u-pcs', code: 'PCS', name: 'Pieces' } },
                ],
              },
            ],
            meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({ success: true, message: 'OK', data: [], meta: { page: 1, limit: 100, total: 0, totalPages: 1 } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('menampilkan daftar produk dan tombol Tambah Produk untuk PURCHASING', async () => {
    renderWithRoles(['PURCHASING']);
    expect(await screen.findByText('SKU-001')).toBeInTheDocument();
    expect(screen.getByText('Kertas A4')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /tambah produk/i })).toBeInTheDocument();
  });

  it('menyembunyikan tombol Tambah Produk untuk role SALES', async () => {
    renderWithRoles(['SALES']);
    expect(await screen.findByText('SKU-001')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /tambah produk/i })).not.toBeInTheDocument();
  });
});
