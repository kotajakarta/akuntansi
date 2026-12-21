import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth.store';
import { useLocaleStore } from '@/stores/locale.store';
import CustomersPage from './customers/pages/customers-page';

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
const page = (data: unknown[]) => ({ success: true, message: 'OK', data, meta: { page: 1, limit: 100, total: data.length, totalPages: 1 } });

const customer = {
  id: 'cust-1', code: 'C-1', name: 'Toko Satu', address: null, city: null, phone: null, email: null, contactPerson: null,
  taxIdType: null, taxIdNumber: null, nitku: null, isPkp: false, paymentTermDays: 0, creditLimit: '0', priceListId: null,
  partnerCategoryId: 'c-active', partnerCategory: { id: 'c-active', code: 'RTL', name: 'Retail' }, isActive: true,
};

describe('edit customer saat opsi kategori dimuat belakangan', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let releaseCategories: () => void = () => undefined;

  beforeEach(() => {
    useLocaleStore.getState().setLocale('id');
    useAuthStore.getState().setSession('tok', { id: 'u1', username: 'u', fullName: 'User', roles: ['SALES'] });
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    const gate = new Promise<void>((resolve) => { releaseCategories = resolve; });
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/partner-categories')) {
        await gate;
        return json(page([{ id: 'c-active', type: 'CUSTOMER', code: 'RTL', name: 'Retail', description: null, isActive: true }]));
      }
      if (url.includes('/customers/cust-1') && init?.method === 'PATCH') return json({ success: true, message: 'OK', data: customer });
      if (url.includes('/customers')) return json(page([customer]));
      return json(page([]));
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('kategori terpasang tetap tampil dan tetap terkirim saat disimpan', async () => {
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><CustomersPage /></MemoryRouter>
      </QueryClientProvider>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Edit Toko Satu' }));
    releaseCategories();
    const dialog = await screen.findByRole('dialog');
    const select = within(dialog).getByLabelText('Kategori') as HTMLSelectElement;
    await within(dialog).findByRole('option', { name: 'RTL — Retail' });
    expect(select.value).toBe('c-active');
    await userEvent.click(within(dialog).getByRole('button', { name: /simpan/i }));
    await waitFor(() => {
      const patch = fetchMock.mock.calls.find(([u, i]) => String(u).includes('/customers/cust-1') && i?.method === 'PATCH');
      expect(patch).toBeDefined();
      expect(JSON.parse(String(patch?.[1]?.body))).toMatchObject({ partnerCategoryId: 'c-active' });
    });
  });
});
