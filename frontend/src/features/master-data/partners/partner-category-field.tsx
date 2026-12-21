import type { ReactNode } from 'react';
import { TranslatedOption } from '@/components/shared/translated-text';
import { Select } from '@/components/ui/input';
import { useT } from '@/lib/i18n/translations';
import type { PartnerType } from '@/features/master-data/partner-categories/pages/partner-categories-page';
import { usePartnerCategories } from '@/features/master-data/partner-categories/use-partner-categories';

/**
 * Field Kategori di form partner (terkontrol): hanya kategori aktif sesuai tipe, ditambah kategori yang sedang
 * terpasang (`keepId`) walau sudah nonaktif. <select> dan opsinya dirender di komponen yang sama agar nilai
 * diterapkan ulang saat opsi selesai dimuat (async).
 */
export function PartnerCategorySelect({
  id,
  type,
  value,
  onChange,
  keepId,
}: {
  id: string;
  type: PartnerType;
  value: string;
  onChange: (value: string) => void;
  keepId?: string | null;
}): ReactNode {
  const { bi } = useT();
  const { data } = usePartnerCategories(type);
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{bi('— Tanpa Kategori —', '— No Category —')}</option>
      {data
        .filter((c) => c.isActive || c.id === keepId)
        .map((c) => (
          <TranslatedOption
            key={c.id}
            value={c.id}
            prefix={`${c.code} — `}
            text={c.name}
            suffix={c.isActive ? '' : ` (${bi('nonaktif', 'inactive')})`}
          />
        ))}
    </Select>
  );
}

/** Dropdown filter Kategori untuk toolbar daftar customer/supplier. */
export function PartnerCategoryFilter({
  type,
  value,
  onChange,
}: {
  type: PartnerType;
  value: string;
  onChange: (value: string) => void;
}): ReactNode {
  const { bi } = useT();
  const { data } = usePartnerCategories(type);
  return (
    <Select aria-label={bi('Filter kategori', 'Category filter')} value={value} onChange={(e) => onChange(e.target.value)} className="w-44">
      <option value="">{bi('Semua Kategori', 'All Categories')}</option>
      {data.map((c) => (
        <TranslatedOption key={c.id} value={c.id} text={c.name} />
      ))}
    </Select>
  );
}
