import { useEffect, useState, type ReactNode } from 'react';
import { Languages, Loader2 } from 'lucide-react';
import { requestTranslation, translateSingle } from '@/lib/i18n/auto-translate';
import { useT } from '@/lib/i18n/translations';
import type { Locale } from '@/stores/locale.store';
import { cn } from '@/lib/utils';

/**
 * Hook untuk menerjemahkan teks data dari database secara otomatis ketika bahasa aktif bukan 'id'.
 * Saat locale === 'id', langsung mengembalikan teks asli dengan 0 request API.
 */
export function useTranslatedValue(
  text: string | null | undefined,
  sourceLang: Locale | 'auto' = 'id',
): string {
  const { locale } = useT();
  const [translated, setTranslated] = useState<string | null>(null);

  useEffect(() => {
    if (!text || locale === 'id') {
      setTranslated(null);
      return;
    }
    let active = true;
    void requestTranslation(text, locale, sourceLang).then((result) => {
      if (active) setTranslated(result);
    });
    return () => {
      active = false;
    };
  }, [text, locale, sourceLang]);

  if (!text) return '';
  return locale === 'id' ? text : (translated ?? text);
}

/**
 * Menampilkan teks data dari database secara otomatis diterjemahkan ketika bahasa aktif bukan 'id'.
 * Saat locale === 'id', langsung me-render teks asli dengan 0 request API.
 */
export function TranslatedText({
  text,
  sourceLang = 'id',
  className,
}: {
  text: string | null | undefined;
  sourceLang?: Locale | 'auto';
  className?: string;
}): ReactNode {
  const display = useTranslatedValue(text, sourceLang);
  if (!text) return null;
  return <span className={className}>{display}</span>;
}

/**
 * Merender elemen <option> murni (valid HTML di dalam <select>) dengan auto-translate teks data dari DB.
 * Seluruh <TranslatedOption> dalam satu dropdown otomatis di-batch ke 1 request /i18n/translate saat locale !== 'id'.
 */
export function TranslatedOption({
  value,
  text,
  prefix = '',
  suffix = '',
  sourceLang = 'id',
}: {
  value: string;
  text: string;
  prefix?: string;
  suffix?: string;
  sourceLang?: Locale | 'auto';
}): ReactNode {
  const translated = useTranslatedValue(text, sourceLang);
  return (
    <option value={value}>
      {prefix}
      {translated}
      {suffix}
    </option>
  );
}

/**
 * Tombol kecil di sebelah field form untuk menerjemahkan value isian via Google Translate API.
 */
export function TranslateInputButton({
  value,
  onTranslated,
  targetLang,
  className,
}: {
  value: string | undefined;
  onTranslated: (translated: string) => void;
  targetLang?: Locale;
  className?: string;
}): ReactNode {
  const { t, locale } = useT();
  const [loading, setLoading] = useState(false);
  const target: Locale = targetLang ?? (locale === 'en' ? 'en' : 'en');

  const handleClick = async (): Promise<void> => {
    if (!value?.trim() || loading) return;
    setLoading(true);
    try {
      const result = await translateSingle(value, target, 'auto');
      onTranslated(result);
    } finally {
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={loading || !value?.trim()}
      title={`${t('common.translateField')} (${target.toUpperCase()})`}
      aria-label={`${t('common.translateField')} (${target.toUpperCase()})`}
      className={cn(
        'inline-flex h-7 items-center gap-1 rounded-md border border-border bg-surface-subtle px-2 text-[11px] font-medium text-fg-muted',
        'transition-colors hover:border-border-strong hover:bg-surface-hover hover:text-primary',
        'disabled:pointer-events-none disabled:opacity-40 cursor-pointer',
        className,
      )}
    >
      {loading ? (
        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
      ) : (
        <Languages className="h-3 w-3" aria-hidden="true" />
      )}
      <span>{target.toUpperCase()}</span>
    </button>
  );
}
