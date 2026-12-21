import { UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import type { TaxSnapshot } from '../../../common/documents/line-amounts';

/** Ambil snapshot tarif pajak yang aktif dan berlaku pada tanggal dokumen. */
export async function resolveTaxSnapshot(
  tx: Prisma.TransactionClient,
  taxRateId: string,
  date: Date,
): Promise<TaxSnapshot> {
  const rate = await tx.taxRate.findFirst({
    where: {
      id: taxRateId,
      deletedAt: null,
      isActive: true,
      validFrom: { lte: date },
      OR: [{ validTo: null }, { validTo: { gte: date } }],
    },
  });
  if (!rate) throw new UnprocessableEntityException('Tarif pajak tidak berlaku pada tanggal dokumen');
  return {
    taxRateId: rate.id,
    ratePercent: rate.ratePercent,
    dppNumerator: rate.dppNumerator,
    dppDenominator: rate.dppDenominator,
  };
}
