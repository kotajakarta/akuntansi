import { Injectable } from '@nestjs/common';
import { AppConfig } from '../../core/config/app-config';
import type { TranslateProvider } from '../../core/config/env.validation';
import type { TranslateTextsDto } from './dto/translate.dto';

export type TranslateResult = {
  translations: string[];
  provider: TranslateProvider;
};

type CacheEntry = {
  value: string;
  expiresAt: number;
};

const MAX_CACHE_ENTRIES = 5_000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1_000;
const REQUEST_TIMEOUT_MS = 4_000;
const MAX_CONCURRENCY = 4;

/** Whitelist endpoint tetap (mencegah SSRF). */
const FREE_TRANSLATE_BASE = 'https://translate.googleapis.com/translate_a/single';
const CLOUD_TRANSLATE_ENDPOINT = 'https://translation.googleapis.com/language/translate/v2';

@Injectable()
export class TranslationService {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(private readonly config: AppConfig) {}

  async translateBatch(dto: TranslateTextsDto): Promise<TranslateResult> {
    const provider = this.config.get('TRANSLATE_PROVIDER');
    const source = dto.sourceLang ?? 'auto';
    const target = dto.targetLang;

    if (provider === 'disabled' || (source !== 'auto' && source === target)) {
      return { translations: [...dto.texts], provider };
    }

    const now = Date.now();
    const resolved = new Map<string, string>();
    const misses: string[] = [];

    for (const raw of dto.texts) {
      const trimmed = raw.trim();
      if (!trimmed) {
        resolved.set(raw, raw);
        continue;
      }
      if (resolved.has(raw)) continue;
      const cached = this.getCached(this.cacheKey(source, target, raw), now);
      if (cached !== undefined) {
        resolved.set(raw, cached);
      } else {
        resolved.set(raw, raw);
        misses.push(raw);
      }
    }

    if (misses.length > 0) {
      if (provider === 'google_cloud') {
        const apiKey = this.config.get('GOOGLE_TRANSLATE_API_KEY');
        if (apiKey) {
          const translatedList = await this.translateGoogleCloud(misses, source, target, apiKey);
          misses.forEach((text, i) => {
            const val = translatedList[i];
            if (val !== undefined) {
              resolved.set(text, val);
              this.setCached(this.cacheKey(source, target, text), val, now);
            }
          });
        }
      } else {
        await this.runWithConcurrency(misses, MAX_CONCURRENCY, async (text) => {
          const val = await this.translateFree(text, source, target);
          if (val !== undefined) {
            resolved.set(text, val);
            this.setCached(this.cacheKey(source, target, text), val, now);
          }
        });
      }
    }

    return {
      translations: dto.texts.map((t) => resolved.get(t) ?? t),
      provider,
    };
  }

  private cacheKey(source: string, target: string, text: string): string {
    return `${source}:${target}:${text}`;
  }

  private getCached(key: string, now: number): string | undefined {
    const entry = this.cache.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= now) {
      this.cache.delete(key);
      return undefined;
    }
    // LRU touch
    this.cache.delete(key);
    this.cache.set(key, entry);
    return entry.value;
  }

  private setCached(key: string, value: string, now: number): void {
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) this.cache.delete(oldestKey);
    }
    this.cache.set(key, { value, expiresAt: now + CACHE_TTL_MS });
  }

  private async translateFree(text: string, source: string, target: string): Promise<string | undefined> {
    try {
      const url = new URL(FREE_TRANSLATE_BASE);
      url.searchParams.set('client', 'gtx');
      url.searchParams.set('sl', source);
      url.searchParams.set('tl', target);
      url.searchParams.set('dt', 't');
      url.searchParams.set('q', text);

      const res = await fetch(url.toString(), {
        method: 'GET',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) return undefined;
      const body: unknown = await res.json();
      if (!Array.isArray(body) || !Array.isArray(body[0])) return undefined;
      const parts = (body[0] as unknown[])
        .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
        .join('');
      return parts || undefined;
    } catch {
      return undefined;
    }
  }

  private async translateGoogleCloud(
    texts: string[],
    source: string,
    target: string,
    apiKey: string,
  ): Promise<Array<string | undefined>> {
    try {
      const payload: Record<string, unknown> = { q: texts, target, format: 'text' };
      if (source !== 'auto') payload.source = source;
      const res = await fetch(CLOUD_TRANSLATE_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) return texts.map(() => undefined);
      const body = (await res.json()) as {
        data?: { translations?: Array<{ translatedText?: string }> };
      };
      const items = body.data?.translations ?? [];
      return texts.map((_, i) => items[i]?.translatedText);
    } catch {
      return texts.map(() => undefined);
    }
  }

  private async runWithConcurrency<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
    let idx = 0;
    const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (idx < items.length) {
        const current = items[idx];
        idx += 1;
        if (current !== undefined) await worker(current);
      }
    });
    await Promise.all(runners);
  }
}
