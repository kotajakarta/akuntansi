import type { Prisma } from '../../../generated/prisma/client';

/**
 * Satuan produk yang sudah dirujuk daftar harga atau baris dokumen apa pun tidak
 * boleh dihapus (faktor konversinya sudah menjadi snapshot di dokumen).
 */
export async function isProductUomUsed(tx: Prisma.TransactionClient, productId: string, uomId: string): Promise<boolean> {
  const where = { productId, uomId };
  // Berurutan (satu koneksi transaksi) dan berhenti di rujukan pertama.
  const checks: (() => Promise<number>)[] = [
    () => tx.priceListItem.count({ where }),
    () => tx.stockTransferLine.count({ where }),
    () => tx.purchaseOrderLine.count({ where }),
    () => tx.goodsReceiptLine.count({ where }),
    () => tx.supplierBillLine.count({ where }),
    () => tx.salesOrderLine.count({ where }),
    () => tx.deliveryOrderLine.count({ where }),
    () => tx.salesInvoiceLine.count({ where }),
    () => tx.salesReturnLine.count({ where }),
  ];
  for (const check of checks) {
    if ((await check()) > 0) return true;
  }
  return false;
}
