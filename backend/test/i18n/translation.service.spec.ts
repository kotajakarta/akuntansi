import { jest } from '@jest/globals';
import type { AppConfig } from '../../src/core/config/app-config';
import type { TranslateProvider } from '../../src/core/config/env.validation';
import { TranslationService } from '../../src/modules/i18n/translation.service';

function makeConfig(provider: TranslateProvider, apiKey?: string): AppConfig {
  return {
    get: (key: string) => {
      if (key === 'TRANSLATE_PROVIDER') return provider;
      if (key === 'GOOGLE_TRANSLATE_API_KEY') return apiKey;
      return undefined;
    },
  } as unknown as AppConfig;
}

describe('TranslationService', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('menerjemahkan via endpoint gratis, menduplikasi teks unik, dan menyimpan ke cache', async () => {
    const fetchMock = jest.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      json: async () => [[['Goods Receipt', 'Penerimaan Barang', null, null, 10]]],
    } as Response);
    global.fetch = fetchMock;

    const svc = new TranslationService(makeConfig('free'));
    const first = await svc.translateBatch({
      texts: ['Penerimaan Barang', 'Penerimaan Barang'],
      targetLang: 'en',
      sourceLang: 'id',
    });
    expect(first.translations).toEqual(['Goods Receipt', 'Goods Receipt']);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Panggilan kedua harus memakai cache tanpa fetch baru
    const second = await svc.translateBatch({
      texts: ['Penerimaan Barang'],
      targetLang: 'en',
      sourceLang: 'id',
    });
    expect(second.translations).toEqual(['Goods Receipt']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('melakukan graceful fallback ke teks asli bila endpoint terkena HTTP 429', async () => {
    const fetchMock = jest.fn<typeof fetch>().mockResolvedValue({ ok: false, status: 429 } as Response);
    global.fetch = fetchMock;

    const svc = new TranslationService(makeConfig('free'));
    const res = await svc.translateBatch({ texts: ['Kertas A4'], targetLang: 'en' });
    expect(res.translations).toEqual(['Kertas A4']);
  });

  it('langsung mengembalikan teks asli tanpa fetch ketika TRANSLATE_PROVIDER=disabled', async () => {
    const fetchMock = jest.fn<typeof fetch>();
    global.fetch = fetchMock;

    const svc = new TranslationService(makeConfig('disabled'));
    const res = await svc.translateBatch({ texts: ['Kertas A4'], targetLang: 'en' });
    expect(res.translations).toEqual(['Kertas A4']);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
