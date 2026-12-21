import { z } from 'zod';
import { en, id } from 'zod/locales';
import { localize } from '@/lib/i18n/translations';
import { getLocale, useLocaleStore, type Locale } from '@/stores/locale.store';

/**
 * Teks validasi bilingual yang di-resolve SAAT validasi berjalan (bukan saat modul di-load),
 * sehingga schema zod boleh tetap didefinisikan di level modul. Dipakai di `ctx.addIssue`.
 */
export function vtext(idText: string, enText: string): string {
  return localize(getLocale(), idText, enText);
}

/**
 * Parameter pesan error zod bilingual, contoh: `z.string().min(1, vmsg('Nama wajib diisi', 'Name is required'))`.
 */
export function vmsg(idText: string, enText: string): { error: () => string } {
  return { error: () => vtext(idText, enText) };
}

/** Menyelaraskan bahasa pesan bawaan zod (yang tidak diberi pesan custom) dengan locale aplikasi. */
export function syncZodLocale(locale: Locale): void {
  z.config(locale === 'en' ? en() : id());
}

syncZodLocale(getLocale());
useLocaleStore.subscribe((state, prev) => {
  if (state.locale !== prev.locale) syncZodLocale(state.locale);
});
