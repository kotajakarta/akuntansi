import { ConflictException, UnprocessableEntityException } from '@nestjs/common';
import { parseDateOnly, todayIn } from '../../../common/validation/date-only';
import type { Prisma } from '../../../generated/prisma/client';

export const INVALID_STATUS_MESSAGE = 'Status dokumen tidak mengizinkan aksi ini';

export function invalidStatus(): ConflictException {
  return new ConflictException(INVALID_STATUS_MESSAGE);
}

/** Tanggal dokumen tidak boleh melewati hari ini (zona waktu perusahaan). */
export async function documentDate(tx: Prisma.TransactionClient, value: string): Promise<Date> {
  const setting = await tx.companySetting.findUniqueOrThrow({ where: { id: 1 }, select: { timezone: true } });
  if (value > todayIn(setting.timezone)) throw new UnprocessableEntityException('Tanggal tidak boleh di masa depan');
  return parseDateOnly(value);
}

/** Produk aktif & belum dihapus; urutan mengikuti ids. */
export async function activeProducts<T extends Prisma.ProductSelect>(
  tx: Prisma.TransactionClient,
  ids: string[],
  select: T,
): Promise<Prisma.ProductGetPayload<{ select: T }>[]> {
  const unique = [...new Set(ids)];
  const rows = await tx.product.findMany({ where: { id: { in: unique }, deletedAt: null, isActive: true }, select });
  if (rows.length !== unique.length) throw new UnprocessableEntityException('Produk tidak ditemukan atau tidak aktif');
  return rows;
}
