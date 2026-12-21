import { apiPost } from '@/lib/api-client';
import type { Locale } from '@/stores/locale.store';

type SourceLang = Locale | 'auto';
type PendingItem = {
  text: string;
  resolve: (value: string) => void;
};

const clientCache = new Map<string, string>();
const queues = new Map<string, PendingItem[]>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

const BATCH_WINDOW_MS = 40;
const MAX_BATCH_SIZE = 50;
const NUMERIC_OR_CODE_ONLY = /^[0-9.,\-/:\s]+$/;

function cacheKey(source: SourceLang, target: Locale, text: string): string {
  return `${source}:${target}:${text}`;
}

export function shouldSkipAutoTranslate(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (NUMERIC_OR_CODE_ONLY.test(trimmed)) return true;
  return false;
}

async function flushQueue(bucketKey: string, source: SourceLang, target: Locale): Promise<void> {
  const batch = queues.get(bucketKey);
  queues.delete(bucketKey);
  timers.delete(bucketKey);
  if (!batch || batch.length === 0) return;

  for (let start = 0; start < batch.length; start += MAX_BATCH_SIZE) {
    const slice = batch.slice(start, start + MAX_BATCH_SIZE);
    const uniqueTexts = Array.from(new Set(slice.map((item) => item.text)));
    try {
      const res = await apiPost<{ translations: string[] }>('/i18n/translate', {
        texts: uniqueTexts,
        targetLang: target,
        sourceLang: source,
      });
      const list = res.data?.translations ?? [];
      const map = new Map<string, string>();
      uniqueTexts.forEach((orig, idx) => {
        const translated = list[idx] ?? orig;
        map.set(orig, translated);
        clientCache.set(cacheKey(source, target, orig), translated);
      });
      for (const item of slice) {
        item.resolve(map.get(item.text) ?? item.text);
      }
    } catch {
      for (const item of slice) {
        item.resolve(item.text);
      }
    }
  }
}

/**
 * Mengantrekan teks untuk diterjemahkan secara batch via POST /api/v1/i18n/translate.
 * Menggunakan cache client agar teks yang sama tidak dipanggil ulang.
 */
export function requestTranslation(text: string, target: Locale, source: SourceLang = 'auto'): Promise<string> {
  if (shouldSkipAutoTranslate(text) || (source !== 'auto' && source === target)) {
    return Promise.resolve(text);
  }
  const key = cacheKey(source, target, text);
  const cached = clientCache.get(key);
  if (cached !== undefined) return Promise.resolve(cached);

  const bucketKey = `${source}:${target}`;
  return new Promise<string>((resolve) => {
    const list = queues.get(bucketKey) ?? [];
    list.push({ text, resolve });
    queues.set(bucketKey, list);

    if (!timers.has(bucketKey)) {
      const timer = setTimeout(() => {
        void flushQueue(bucketKey, source, target);
      }, BATCH_WINDOW_MS);
      timers.set(bucketKey, timer);
    }
  });
}

/** Terjemahan langsung 1 teks (untuk tombol Translate di form input). */
export async function translateSingle(text: string, target: Locale, source: SourceLang = 'auto'): Promise<string> {
  if (shouldSkipAutoTranslate(text)) return text;
  const key = cacheKey(source, target, text);
  const cached = clientCache.get(key);
  if (cached !== undefined) return cached;
  try {
    const res = await apiPost<{ translations: string[] }>('/i18n/translate', {
      texts: [text],
      targetLang: target,
      sourceLang: source,
    });
    const out = res.data?.translations?.[0] ?? text;
    clientCache.set(key, out);
    return out;
  } catch {
    return text;
  }
}

export function clearTranslationCache(): void {
  clientCache.clear();
}
