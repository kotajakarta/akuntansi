import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '@/lib/permissions';
import { useAuthStore } from '@/stores/auth.store';
import { useLocaleStore } from '@/stores/locale.store';
import type { CoaAccount } from './coa-tree';
import CoaPage from './pages/coa-page';

function renderWithRoles(roles: Role[]) {
  useAuthStore.getState().setSession('tok', { id: 'u1', username: 'u', fullName: 'User', roles });
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <CoaPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

const acc = (id: string, code: string, name: string, parentId: string | null, isPostable: boolean): CoaAccount => ({
  id,
  code,
  name,
  type: 'ASSET',
  normalBalance: 'DEBIT',
  parentId,
  isPostable,
  isActive: true,
  isSystem: true,
  hasJournals: false,
});

const ACCOUNTS: CoaAccount[] = [
  acc('a3', '1-1400', 'Persediaan', 'a2', true),
  acc('a1', '1-0000', 'Aset', null, false),
  acc('a2', '1-1000', 'Aset Lancar', 'a1', false),
  acc('a4', '1-1500', 'PPN Masukan', 'a2', true),
];

describe('CoaPage', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    useLocaleStore.getState().setLocale('id');
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/account-mappings/') && init?.method === 'PATCH') {
        return json({ success: true, message: 'OK', data: { key: 'INVENTORY', account: { id: 'a4', code: '1-1500', name: 'PPN Masukan' } } });
      }
      if (url.includes('/account-mappings')) {
        return json({
          success: true,
          message: 'OK',
          data: [
            { key: 'INVENTORY', account: { id: 'a3', code: '1-1400', name: 'Persediaan' } },
            { key: 'AR', account: null },
          ],
        });
      }
      return json({ success: true, message: 'OK', data: ACCOUNTS });
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('menampilkan akun berbentuk pohon: urut kode dengan anak di bawah induk', async () => {
    renderWithRoles(['FINANCE']);
    await screen.findByText('1-1400');
    const table = screen.getByRole('table', { name: /bagan akun/i });
    const codes = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell')[0]?.textContent);
    expect(codes).toEqual(['1-0000', '1-1000', '1-1400', '1-1500']);
    expect(screen.getByTestId('coa-row-a3')).toHaveAttribute('data-depth', '2');
  });

  it('tombol Tambah Akun hanya untuk role dengan finance.coa', async () => {
    const { unmount } = renderWithRoles(['FINANCE']);
    await screen.findByText('1-1400');
    expect(screen.getByRole('button', { name: /tambah akun/i })).toBeInTheDocument();
    unmount();
    renderWithRoles(['PURCHASING']);
    await screen.findByText('1-1400');
    expect(screen.queryByRole('button', { name: /tambah akun/i })).not.toBeInTheDocument();
  });

  it('tab Pemetaan memuat pemetaan dan PATCH saat akun diganti', async () => {
    renderWithRoles(['FINANCE']);
    await screen.findByText('1-1400');
    await userEvent.click(screen.getByRole('tab', { name: /pemetaan akun/i }));
    const select = await screen.findByRole('combobox', { name: /persediaan/i });
    expect(select).toHaveValue('a3');
    await userEvent.selectOptions(select, 'a4');
    await waitFor(() =>
      expect(
        fetchMock.mock.calls.some(
          ([input, init]) => String(input).includes('/account-mappings/INVENTORY') && init?.method === 'PATCH' && String(init.body).includes('a4'),
        ),
      ).toBe(true),
    );
  });
});
