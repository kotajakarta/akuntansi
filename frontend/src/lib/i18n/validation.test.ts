import { beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { useLocaleStore } from '@/stores/locale.store';
import { vmsg, vtext } from '@/lib/i18n/validation';

const schema = z
  .object({
    name: z.string().trim().min(1, vmsg('Nama wajib diisi', 'Name is required')),
    code: z.string().max(3),
    pair: z.string(),
  })
  .superRefine((val, ctx) => {
    if (val.pair === 'x') {
      ctx.addIssue({ code: 'custom', path: ['pair'], message: vtext('Pasangan salah', 'Invalid pair') });
    }
  });

function messages(input: unknown): string[] {
  const res = schema.safeParse(input);
  return res.success ? [] : res.error.issues.map((i) => i.message);
}

describe('validation i18n', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useLocaleStore.getState().setLocale('id');
  });

  it('pesan custom mengikuti locale aktif saat validasi dijalankan', () => {
    expect(messages({ name: '', code: 'A', pair: 'x' })).toEqual(['Nama wajib diisi', 'Pasangan salah']);
    useLocaleStore.getState().setLocale('en');
    expect(messages({ name: '', code: 'A', pair: 'x' })).toEqual(['Name is required', 'Invalid pair']);
  });

  it('pesan bawaan zod ikut berganti bahasa', () => {
    const [idMsg] = messages({ name: 'A', code: 'ABCD', pair: '' });
    useLocaleStore.getState().setLocale('en');
    const [enMsg] = messages({ name: 'A', code: 'ABCD', pair: '' });
    expect(idMsg).toMatch(/terlalu|maksimal|besar/i);
    expect(enMsg).toMatch(/too big/i);
  });
});
