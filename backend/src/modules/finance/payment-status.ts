import type { Prisma } from '../../generated/prisma/client';
import type { PaymentStatus } from '../../generated/prisma/enums';

/** Menentukan status pelunasan dokumen dari grandTotal dan nilai yang sudah diselesaikan (paid + credited). */
export function paymentStatusOf(grandTotal: Prisma.Decimal, settled: Prisma.Decimal): PaymentStatus {
  if (grandTotal.lte(0) || settled.gte(grandTotal)) return 'PAID';
  if (settled.gt(0)) return 'PARTIAL';
  return 'UNPAID';
}
