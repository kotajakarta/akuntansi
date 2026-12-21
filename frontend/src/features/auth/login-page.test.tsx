import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/stores/auth.store';
import { LoginPage } from './pages/login-page';

function renderLogin() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<div>Halaman Dashboard</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('LoginPage', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    useAuthStore.getState().clearSession();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('memiliki atribut autofill & aksesibilitas sign-in yang tepat serta toggle tampilkan password', async () => {
    const user = userEvent.setup();
    renderLogin();

    const username = screen.getByLabelText(/username/i);
    const password = screen.getByLabelText(/^password/i);
    expect(username).toHaveAttribute('autocomplete', 'username');
    expect(username).toHaveAttribute('spellcheck', 'false');
    expect(username).toBeRequired();
    expect(password).toHaveAttribute('autocomplete', 'current-password');
    expect(password).toHaveAttribute('type', 'password');
    expect(password).toBeRequired();

    await user.click(screen.getByRole('button', { name: /tampilkan password/i }));
    expect(password).toHaveAttribute('type', 'text');
  });

  it('sukses login menyimpan sesi ke auth store dan mengarahkan ke dashboard', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          message: 'Login berhasil',
          data: {
            accessToken: 'jwt-123',
            expiresIn: 900,
            user: { id: 'u1', username: 'superadmin', fullName: 'Super Admin', roles: ['SUPER_ADMIN'] },
          },
          meta: null,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    renderLogin();
    await user.type(screen.getByLabelText(/username/i), 'superadmin');
    await user.type(screen.getByLabelText(/^password/i), 'password-rahasia-123');
    await user.click(screen.getByRole('button', { name: /^masuk$/i }));

    await waitFor(() => expect(screen.getByText('Halaman Dashboard')).toBeInTheDocument());
    expect(useAuthStore.getState().accessToken).toBe('jwt-123');
    expect(useAuthStore.getState().user?.username).toBe('superadmin');
  });

  it('menampilkan pesan error saat kredensial salah', async () => {
    const user = userEvent.setup();
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ success: false, message: 'Username atau password salah', data: null, meta: null }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    renderLogin();
    await user.type(screen.getByLabelText(/username/i), 'admin');
    await user.type(screen.getByLabelText(/^password/i), 'salah');
    await user.click(screen.getByRole('button', { name: /^masuk$/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Username atau password salah');
  });
});
