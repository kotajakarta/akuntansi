import { useAuthStore, type AuthUser } from '@/stores/auth.store';

export type PageMeta = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export type ApiResponse<T> = {
  success: true;
  message: string;
  data: T;
  meta: PageMeta | null;
};

export type FieldError = {
  field: string;
  messages: string[];
};

type ApiErrorBody = {
  success?: false;
  message?: string;
  errors?: FieldError[];
};

export class ApiError extends Error {
  readonly status: number;
  readonly errors: FieldError[];

  constructor(status: number, message: string, errors: FieldError[] = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.errors = errors;
  }
}

export type PaginatedResult<T> = {
  items: T[];
  meta: PageMeta;
};

const API_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, '') ?? '/api/v1';

let refreshPromise: Promise<string | null> | null = null;

type RefreshPayload = {
  accessToken: string;
  expiresIn: number;
  user: AuthUser;
};

/** Single-flight refresh menggunakan cookie HttpOnly `rt` pada /api/v1/auth/refresh. */
export async function refreshAccessToken(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: { Accept: 'application/json' },
        });
        if (!res.ok) {
          useAuthStore.getState().clearSession();
          return null;
        }
        const json = (await res.json()) as ApiResponse<RefreshPayload>;
        useAuthStore.getState().setSession(json.data.accessToken, json.data.user);
        return json.data.accessToken;
      } catch {
        useAuthStore.getState().clearSession();
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

export type RequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | boolean | null | undefined>;
  skipAuthRefresh?: boolean;
  signal?: AbortSignal;
};

function buildUrl(path: string, query?: RequestOptions['query']): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  if (!query) return `${API_BASE}${normalized}`;
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    params.set(k, String(v));
  }
  const qs = params.toString();
  return qs ? `${API_BASE}${normalized}?${qs}` : `${API_BASE}${normalized}`;
}

async function parseError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as ApiErrorBody;
    return new ApiError(res.status, body.message || `Permintaan gagal (${res.status})`, body.errors ?? []);
  } catch {
    return new ApiError(res.status, `Permintaan gagal (${res.status})`);
  }
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<ApiResponse<T>> {
  const url = buildUrl(path, options.query);
  const execute = async (token: string | null): Promise<Response> => {
    const headers = new Headers({ Accept: 'application/json' });
    if (token) headers.set('Authorization', `Bearer ${token}`);
    let payload: string | undefined;
    if (options.body !== undefined) {
      headers.set('Content-Type', 'application/json');
      payload = JSON.stringify(options.body);
    }
    return fetch(url, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers,
      body: payload,
      signal: options.signal,
    });
  };

  let res = await execute(useAuthStore.getState().accessToken);

  if (res.status === 401 && !options.skipAuthRefresh && !path.startsWith('/auth/')) {
    const nextToken = await refreshAccessToken();
    if (nextToken) {
      res = await execute(nextToken);
    }
  }

  if (!res.ok) {
    throw await parseError(res);
  }
  return (await res.json()) as ApiResponse<T>;
}

export function apiGet<T>(path: string, query?: RequestOptions['query'], signal?: AbortSignal): Promise<ApiResponse<T>> {
  return apiRequest<T>(path, { method: 'GET', query, signal });
}

export async function apiList<T>(
  path: string,
  query?: RequestOptions['query'],
  signal?: AbortSignal,
): Promise<PaginatedResult<T>> {
  const res = await apiGet<T[]>(path, query, signal);
  return {
    items: res.data,
    meta: res.meta ?? { page: 1, limit: res.data.length || 20, total: res.data.length, totalPages: 1 },
  };
}

export function apiPost<T>(path: string, body?: unknown, options?: Omit<RequestOptions, 'method' | 'body'>): Promise<ApiResponse<T>> {
  return apiRequest<T>(path, { ...options, method: 'POST', body });
}

export function apiPatch<T>(path: string, body?: unknown): Promise<ApiResponse<T>> {
  return apiRequest<T>(path, { method: 'PATCH', body });
}

export function apiDelete<T = null>(path: string): Promise<ApiResponse<T>> {
  return apiRequest<T>(path, { method: 'DELETE' });
}

/** Mengunduh file CSV/Excel terautentikasi melalui Bearer token dengan retry refresh 401. */
export async function apiDownloadCsv(
  path: string,
  filename: string,
  query?: RequestOptions['query'],
): Promise<void> {
  const url = buildUrl(path, query);
  const run = (token: string | null): Promise<Response> => {
    const headers = new Headers({ Accept: 'text/csv' });
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return fetch(url, { method: 'GET', credentials: 'include', headers });
  };

  let res = await run(useAuthStore.getState().accessToken);
  if (res.status === 401) {
    const nextToken = await refreshAccessToken();
    if (nextToken) res = await run(nextToken);
  }
  if (!res.ok) throw await parseError(res);

  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}
