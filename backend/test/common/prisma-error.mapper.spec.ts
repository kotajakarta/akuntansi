import { Prisma } from '../../src/generated/prisma/client';
import { mapPrismaError } from '../../src/common/http/prisma-error.mapper';

function known(code: string, meta?: Record<string, unknown>): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('db error', { code, clientVersion: '7.10.1', meta });
}

describe('mapPrismaError', () => {
  it('P2002 → 409 duplikat', () => {
    expect(mapPrismaError(known('P2002'))).toEqual({ status: 409, message: 'Data sudah ada (duplikat)' });
  });

  it('P2025 → 404', () => {
    expect(mapPrismaError(known('P2025'))).toEqual({ status: 404, message: 'Data tidak ditemukan' });
  });

  it('P2003 → 409 masih dipakai', () => {
    expect(mapPrismaError(known('P2003'))).toEqual({ status: 409, message: 'Data masih dipakai oleh data lain' });
  });

  it('check constraint (SQLSTATE 23514 dari driver adapter) → 422', () => {
    const error = known('P2039', { driverAdapterError: { cause: { code: '23514', kind: 'postgres' } } });
    expect(mapPrismaError(error)).toEqual({ status: 422, message: 'Data melanggar aturan integritas' });
  });

  it('unique violation dari driver adapter (23505) → 409', () => {
    const error = known('P2039', { driverAdapterError: { cause: { code: '23505', kind: 'postgres' } } });
    expect(mapPrismaError(error)?.status).toBe(409);
  });

  it('error lain → null', () => {
    expect(mapPrismaError(new Error('boom'))).toBeNull();
    expect(mapPrismaError(known('P1001'))).toBeNull();
  });
});
