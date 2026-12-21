import { Prisma } from '../../src/generated/prisma/client';
import { paymentStatusOf } from '../../src/modules/finance/payment-status';

describe('paymentStatusOf', () => {
  it.each([
    ['100', '0', 'UNPAID'],
    ['100', '40', 'PARTIAL'],
    ['100', '100', 'PAID'],
    ['0', '0', 'PAID'],
  ])('grandTotal %s, settled %s -> %s', (grand, settled, expected) => {
    expect(paymentStatusOf(new Prisma.Decimal(grand), new Prisma.Decimal(settled))).toBe(expected);
  });
});
