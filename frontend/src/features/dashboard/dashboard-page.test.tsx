import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth.store';
import { DashboardPage } from './pages/dashboard-page';

const mockApiGet = vi.fn();

vi.mock('@/lib/api-client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-client')>('@/lib/api-client');
  return {
    ...actual,
    apiGet: (...args: unknown[]) => mockApiGet(...args),
  };
});

// Recharts ResponsiveContainer membutuhkan ResizeObserver di jsdom
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
globalThis.ResizeObserver = ResizeObserverStub;

describe('DashboardPage', () => {
  beforeEach(() => {
    mockApiGet.mockReset();
    useAuthStore.setState({
      user: {
        id: 'u-1',
        username: 'admin',
        fullName: 'Admin Utama',
        roles: ['SUPER_ADMIN'],
      },
      accessToken: 'tok',
    });
  });

  it('menampilkan KPI eksekutif, grafik tren, dan peringatan stok minimum', async () => {
    mockApiGet.mockImplementation(async (path: string) => {
      if (path === '/settings/company') {
        return {
          data: {
            name: 'PT Maju Bersama',
            legalName: 'PT Maju Bersama Tbk',
            city: 'Jakarta',
            isPkp: true,
            npwp: '0123456789012345',
            timezone: 'Asia/Jakarta',
          },
        };
      }
      if (path === '/reporting/dashboard') {
        return {
          data: {
            totalRevenue: '15000000',
            totalCogs: '9000000',
            grossProfit: '6000000',
            inventoryValuation: '25000000',
            pendingPoCount: 3,
            pendingSoCount: 2,
            lowStockCount: 1,
            lowStockItems: [
              { productId: 'p-1', sku: 'SKU-001', name: 'Kertas A4', minStock: '10', qtyAvailable: '4' },
            ],
            monthlyTrend: [
              { month: '2026-12', label: 'Des 2026', sales: '15000000', purchases: '8000000' },
            ],
          },
        };
      }
      return { data: null };
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DashboardPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(await screen.findByText(/Total Omzet/i)).toBeInTheDocument();
    expect(screen.getByText(/Estimasi Laba Kotor/i)).toBeInTheDocument();
    expect(screen.getByText(/Valuasi Aset Stok/i)).toBeInTheDocument();
    expect(screen.getByText(/3 PO · 2 SO/i)).toBeInTheDocument();
    expect(screen.getByText(/Tren Penjualan vs Pembelian/i)).toBeInTheDocument();
    expect(screen.getByText('SKU-001')).toBeInTheDocument();
    expect(screen.getByText('PT Maju Bersama')).toBeInTheDocument();
  });
});
