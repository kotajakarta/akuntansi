import { Transform } from 'class-transformer';
import { RequestContext } from '../../core/request-context/request-context';

/** Pola kode master (kategori, gudang, supplier, customer, daftar harga). */
export const MASTER_CODE_PATTERN = /^[A-Z0-9._-]{1,30}$/;
export const MASTER_CODE_MESSAGE = 'kode hanya huruf besar, angka, titik, strip, atau garis bawah (maks 30)';

export const Trim = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));

export const TrimUpper = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toUpperCase() : value));

/** Query string "true"/"false" → boolean. */
export const QueryBoolean = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) => (value === 'true' ? true : value === 'false' ? false : value));

export function actorId(): string | null {
  return RequestContext.get()?.userId ?? null;
}
