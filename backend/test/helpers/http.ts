import type { Response } from 'supertest';

/** Mengambil header Set-Cookie untuk cookie bernama `name` (utuh dengan atributnya). */
export function setCookieFor(res: Response, name: string): string | undefined {
  const raw = res.headers['set-cookie'] as unknown;
  const cookies = Array.isArray(raw) ? (raw as string[]) : typeof raw === 'string' ? [raw] : [];
  return cookies.find((cookie) => cookie.startsWith(`${name}=`));
}

/** Nilai `name=value` saja, siap dikirim di header Cookie. */
export function cookiePair(res: Response, name: string): string {
  const cookie = setCookieFor(res, name);
  if (!cookie) throw new Error(`Cookie ${name} tidak ada di respons`);
  return cookie.split(';')[0] ?? '';
}
