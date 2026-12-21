export type ColorScheme = 'light' | 'dark';

const STORAGE_KEY = 'color-scheme';

function getSystemScheme(): ColorScheme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function getStoredScheme(): ColorScheme | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw === 'light' || raw === 'dark' ? raw : null;
  } catch {
    return null;
  }
}

export function getRenderedScheme(): ColorScheme {
  return getStoredScheme() ?? getSystemScheme();
}

function applyMeta(scheme: ColorScheme | null): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (meta) {
    meta.content = scheme ?? 'light dark';
  }
}

/**
 * Toggle 2-state sesuai Modern Web Guidance (dark-mode-toggle):
 * - Target = kebalikan dari tema yang sedang tampil.
 * - Jika berbeda dengan sistem → simpan literal.
 * - Jika sama dengan sistem → hapus entri localStorage agar kembali mengikuti sistem.
 */
export function toggleColorScheme(): ColorScheme {
  const current = getRenderedScheme();
  const target: ColorScheme = current === 'dark' ? 'light' : 'dark';
  const system = getSystemScheme();
  try {
    if (target === system) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, target);
    }
  } catch {
    // Tetap terapkan tema ke halaman walau localStorage diblokir
  }
  applyMeta(target === system ? null : target);
  return target;
}

export function syncMetaFromStorage(): ColorScheme {
  const stored = getStoredScheme();
  applyMeta(stored);
  return stored ?? getSystemScheme();
}

/** Sinkronisasi perubahan tema antar tab dan perubahan preferensi sistem. */
export function subscribeThemeSync(onChange: (rendered: ColorScheme) => void): () => void {
  const onStorage = (event: StorageEvent): void => {
    if (event.key === null || event.key === STORAGE_KEY) {
      onChange(syncMetaFromStorage());
    }
  };
  window.addEventListener('storage', onStorage);

  const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const onMediaChange = (): void => {
    // Jangan pernah menghapus stored override saat sistem berubah; cukup kabarkan tema efektif.
    onChange(getRenderedScheme());
  };
  mq?.addEventListener('change', onMediaChange);

  return () => {
    window.removeEventListener('storage', onStorage);
    mq?.removeEventListener('change', onMediaChange);
  };
}
