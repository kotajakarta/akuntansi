import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearTranslationCache } from '@/lib/i18n/auto-translate';
import { useLocaleStore } from '@/stores/locale.store';
import { TranslatedOption, TranslatedText, TranslateInputButton } from './translated-text';

const mockApiPost = vi.fn();

vi.mock('@/lib/api-client', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api-client')>('@/lib/api-client');
  return {
    ...actual,
    apiPost: (...args: unknown[]) => mockApiPost(...args),
  };
});

describe('TranslatedText & TranslateInputButton', () => {
  beforeEach(() => {
    mockApiPost.mockReset();
    clearTranslationCache();
    useLocaleStore.getState().setLocale('id');
  });

  it('tidak memanggil API saat locale masih ID', () => {
    render(<TranslatedText text="Kertas A4" />);
    expect(screen.getByText('Kertas A4')).toBeInTheDocument();
    expect(mockApiPost).not.toHaveBeenCalled();
  });

  it('memanggil batch /i18n/translate dan menampilkan hasil saat locale EN', async () => {
    useLocaleStore.getState().setLocale('en');
    mockApiPost.mockResolvedValueOnce({ data: { translations: ['A4 Paper'] } });

    render(<TranslatedText text="Kertas A4" />);
    await waitFor(() => {
      expect(screen.getByText('A4 Paper')).toBeInTheDocument();
    });
    expect(mockApiPost).toHaveBeenCalledTimes(1);
    expect(mockApiPost).toHaveBeenCalledWith('/i18n/translate', {
      texts: ['Kertas A4'],
      targetLang: 'en',
      sourceLang: 'id',
    });
  });

  it('TranslateInputButton menerjemahkan value input saat diklik', async () => {
    const user = userEvent.setup();
    const onTranslated = vi.fn();
    mockApiPost.mockResolvedValueOnce({ data: { translations: ['Monthly stock count'] } });

    render(<TranslateInputButton value="Opname bulanan" onTranslated={onTranslated} targetLang="en" />);
    await user.click(screen.getByRole('button', { name: /Terjemahkan isi field/i }));

    await waitFor(() => {
      expect(onTranslated).toHaveBeenCalledWith('Monthly stock count');
    });
  });

  it('TranslatedOption merender teks asli di ID tanpa API dan auto-translate di EN', async () => {
    const { rerender } = render(
      <select aria-label="Filter warehouse" defaultValue="wh-1">
        <TranslatedOption value="wh-1" prefix="WH-01 — " text="Gudang Utama" />
      </select>,
    );
    expect(screen.getByRole('option', { name: 'WH-01 — Gudang Utama' })).toBeInTheDocument();
    expect(mockApiPost).not.toHaveBeenCalled();

    useLocaleStore.getState().setLocale('en');
    mockApiPost.mockResolvedValueOnce({ data: { translations: ['Main Warehouse'] } });

    rerender(
      <select aria-label="Filter warehouse" defaultValue="wh-1">
        <TranslatedOption value="wh-1" prefix="WH-01 — " text="Gudang Utama" />
      </select>,
    );

    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'WH-01 — Main Warehouse' })).toBeInTheDocument();
    });
    expect((screen.getByRole('combobox', { name: 'Filter warehouse' }) as HTMLSelectElement).value).toBe('wh-1');
    expect(mockApiPost).toHaveBeenCalledTimes(1);
  });
});
