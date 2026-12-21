import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearTranslationCache } from '@/lib/i18n/auto-translate';
import { useLocaleStore } from '@/stores/locale.store';
import { TranslatedText, TranslateInputButton } from './translated-text';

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
});
