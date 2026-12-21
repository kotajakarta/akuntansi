import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuthStore } from '../stores/auth.store';
import { ApiError, apiGet } from './api-client';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('api-client', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    useAuthStore.getState().clearSession();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('menyertakan header Authorization Bearer dan credentials include', async () => {
    useAuthStore.getState().setSession('tok-1', {
      id: 'u1',
      username: 'admin',
      fullName: 'Admin',
      roles: ['SUPER_ADMIN'],
    });
    fetchMock.mockResolvedValueOnce(jsonResponse({ success: true, message: 'OK', data: { ok: true }, meta: null }));

    const res = await apiGet<{ ok: boolean }>('/categories');
    expect(res.data.ok).toBe(true);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/v1/categories');
    expect(init?.credentials).toBe('include');
    expect((init?.headers as Headers).get('Authorization')).toBe('Bearer tok-1');
  });

  it('melakukan single-flight refresh saat 401 paralel lalu mengulang request', async () => {
    useAuthStore.getState().setSession('expired', {
      id: 'u1',
      username: 'admin',
      fullName: 'Admin',
      roles: ['SUPER_ADMIN'],
    });

    let refreshCalls = 0;
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input);
      if (url === '/api/v1/auth/refresh') {
        refreshCalls += 1;
        return jsonResponse({
          success: true,
          message: 'OK',
          data: {
            accessToken: 'fresh-token',
            expiresIn: 900,
            user: { id: 'u1', username: 'admin', fullName: 'Admin', roles: ['SUPER_ADMIN'] },
          },
          meta: null,
        });
      }
      const auth = (init?.headers as Headers).get('Authorization');
      if (auth === 'Bearer fresh-token') {
        return jsonResponse({ success: true, message: 'OK', data: { url }, meta: null });
      }
      return jsonResponse({ success: false, message: 'Unauthorized', data: null, meta: null }, 401);
    });

    const [a, b] = await Promise.all([apiGet<{ url: string }>('/uoms'), apiGet<{ url: string }>('/warehouses')]);
    expect(refreshCalls).toBe(1);
    expect(a.data.url).toBe('/api/v1/uoms');
    expect(b.data.url).toBe('/api/v1/warehouses');
    expect(useAuthStore.getState().accessToken).toBe('fresh-token');
  });

  it('melempar ApiError dengan field errors saat 422/400', async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          message: 'Validasi gagal',
          data: null,
          meta: null,
          errors: [{ field: 'code', messages: ['kode wajib diisi'] }],
        },
        400,
      ),
    );

    await expect(apiGet('/categories')).rejects.toMatchObject({
      name: 'ApiError',
      status: 400,
      message: 'Validasi gagal',
      errors: [{ field: 'code', messages: ['kode wajib diisi'] }],
    });
    expect(new ApiError(400, 'x')).toBeInstanceOf(Error);
  });
});
