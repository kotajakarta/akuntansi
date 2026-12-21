import { Prisma } from '../../../generated/prisma/client';

const ZERO = new Prisma.Decimal(0);

/**
 * Total eksposur kredit customer:
 * Σ (grandTotal - paidAmount - creditedAmount) invoice POSTED
 * + Σ max(0, grandTotal SO aktif - Σ grandTotal invoice POSTED pada SO tsb).
 */
export async function customerExposure(
  tx: Prisma.TransactionClient,
  customerId: string,
  excludeSalesOrderId?: string,
): Promise<Prisma.Decimal> {
  const invoices = await tx.salesInvoice.findMany({
    where: { customerId, status: 'POSTED', deletedAt: null },
    select: { salesOrderId: true, grandTotal: true, paidAmount: true, creditedAmount: true },
  });

  let unpaidInvoices = ZERO;
  const invoicedBySo = new Map<string, Prisma.Decimal>();
  for (const inv of invoices) {
    const unpaid = inv.grandTotal.sub(inv.paidAmount).sub(inv.creditedAmount);
    if (unpaid.gt(0)) unpaidInvoices = unpaidInvoices.add(unpaid);
    if (inv.salesOrderId) {
      invoicedBySo.set(inv.salesOrderId, (invoicedBySo.get(inv.salesOrderId) ?? ZERO).add(inv.grandTotal));
    }
  }

  const orders = await tx.salesOrder.findMany({
    where: {
      customerId,
      status: { in: ['CONFIRMED', 'PARTIALLY_SHIPPED', 'SHIPPED'] },
      deletedAt: null,
      ...(excludeSalesOrderId ? { id: { not: excludeSalesOrderId } } : {}),
    },
    select: { id: true, grandTotal: true },
  });

  let uninvoicedOrders = ZERO;
  for (const so of orders) {
    const invoiced = invoicedBySo.get(so.id) ?? ZERO;
    const remaining = so.grandTotal.sub(invoiced);
    if (remaining.gt(0)) uninvoicedOrders = uninvoicedOrders.add(remaining);
  }

  return unpaidInvoices.add(uninvoicedOrders);
}
