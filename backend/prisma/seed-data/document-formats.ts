import type { DocumentType } from '../../src/generated/prisma/enums';

/** Prefix default nomor dokumen: PREFIX-YYYYMM-0001. Bisa diubah di pengaturan. */
export const DOCUMENT_FORMAT_TEMPLATE: Readonly<Record<DocumentType, string>> = {
  PURCHASE_ORDER: 'PO',
  GOODS_RECEIPT: 'GRN',
  SUPPLIER_BILL: 'BILL',
  SALES_ORDER: 'SO',
  DELIVERY_ORDER: 'DO',
  SALES_INVOICE: 'INV',
  SALES_RETURN: 'SR',
  STOCK_ADJUSTMENT: 'ADJ',
  STOCK_TRANSFER: 'TRF',
  PAYMENT_IN: 'RCV',
  PAYMENT_OUT: 'PAY',
  JOURNAL: 'JV',
};
