import { create } from 'zustand';

export type Locale = 'id' | 'en';

const LOCALE_STORAGE_KEY = 'mini-erp:locale';

function readInitialLocale(): Locale {
  try {
    const raw = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (raw === 'en' || raw === 'id') return raw;
  } catch {
    // Abaikan jika localStorage tidak tersedia
  }
  return 'id';
}

function applyDocumentLang(locale: Locale): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
  }
}

type LocaleState = {
  locale: Locale;
  setLocale: (next: Locale) => void;
};

const initialLocale = readInitialLocale();
applyDocumentLang(initialLocale);

export const useLocaleStore = create<LocaleState>((set) => ({
  locale: initialLocale,
  setLocale: (next) => {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Abaikan
    }
    applyDocumentLang(next);
    set({ locale: next });
  },
}));

export function getLocale(): Locale {
  return useLocaleStore.getState().locale;
}
