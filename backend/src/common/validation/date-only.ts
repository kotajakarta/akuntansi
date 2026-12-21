import { ValidateBy, type ValidationOptions } from 'class-validator';

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function isCalendarDate(value: string): boolean {
  const match = DATE_ONLY_PATTERN.exec(value);
  if (!match) return false;
  const [, y, m, d] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  return date.getUTCFullYear() === Number(y) && date.getUTCMonth() === Number(m) - 1 && date.getUTCDate() === Number(d);
}

/** Tanggal kalender `YYYY-MM-DD` (tanpa jam). */
export function IsDateOnly(options?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isDateOnly',
      validator: {
        validate: (value: unknown): boolean => typeof value === 'string' && isCalendarDate(value),
        defaultMessage: (): string => '$property harus tanggal dengan format YYYY-MM-DD',
      },
    },
    options,
  );
}

/** `YYYY-MM-DD` → Date pada 00:00 UTC (cocok untuk kolom `@db.Date`). */
export function parseDateOnly(value: string): Date {
  if (!isCalendarDate(value)) throw new Error(`Tanggal tidak valid: ${value}`);
  return new Date(`${value}T00:00:00.000Z`);
}

/** Tanggal hari ini (`YYYY-MM-DD`) di zona waktu perusahaan. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
