import { Prisma } from '../../generated/prisma/client';

export type MappedError = { status: number; message: string };

function sqlStateOf(error: Prisma.PrismaClientKnownRequestError): string | undefined {
  const adapterError = error.meta?.driverAdapterError;
  if (typeof adapterError !== 'object' || adapterError === null) return undefined;
  const cause = (adapterError as { cause?: unknown }).cause;
  if (typeof cause !== 'object' || cause === null) return undefined;
  const code = (cause as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

/** Menerjemahkan error Prisma/PostgreSQL ke status HTTP dengan pesan aman (tanpa detail DB). */
export function mapPrismaError(error: unknown): MappedError | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null;
  switch (error.code) {
    case 'P2002':
      return { status: 409, message: 'Data sudah ada (duplikat)' };
    case 'P2025':
      return { status: 404, message: 'Data tidak ditemukan' };
    case 'P2003':
      return { status: 409, message: 'Data masih dipakai oleh data lain' };
    default:
      break;
  }
  switch (sqlStateOf(error)) {
    case '23514':
      return { status: 422, message: 'Data melanggar aturan integritas' };
    case '23505':
      return { status: 409, message: 'Data sudah ada (duplikat)' };
    case '23503':
      return { status: 409, message: 'Data masih dipakai oleh data lain' };
    default:
      return null;
  }
}
