import type { Prisma } from '../../../generated/prisma/client';

/**
 * Satuan produk yang sudah dirujuk daftar harga atau baris dokumen apa pun tidak
 * boleh dihapus (faktor konversinya sudah menjadi snapshot di dokumen).
 */
export async function isProductUomUsed(tx: Prisma.TransactionClient, productId: string, uomId: string): Promise<boolean> {
  const where = { productId, uomId };
  const counts = await Promise.all([
    tx.priceListItem.count({ where }),
    tx.stockTransferLine.count({ where }),
    tx.purchaseOrderLine.count({ where }),
    tx.goodsReceiptLine.count({ where }),
    tx.supplierBillLine.count({ where }),
    tx.salesOrderLine.count({ where }),
    tx.deliveryOrderLine.count({ where }),
    tx.salesInvoiceLine.count({ where }),
    tx.salesReturnLine.count({ where }),
  ]);
  return counts.some((count) => count > 0);
}
