-- AlterTable
ALTER TABLE "sales_invoices" ADD COLUMN     "credited_amount" DECIMAL(18,2) NOT NULL DEFAULT 0;


-- Pengaman integritas dokumen Fase 4
ALTER TABLE "supplier_bills" ADD CONSTRAINT "supplier_bills_paid_range" CHECK ("paid_amount" >= 0 AND "paid_amount" <= "grand_total");
ALTER TABLE "sales_invoices" ADD CONSTRAINT "sales_invoices_settled_range" CHECK ("paid_amount" >= 0 AND "credited_amount" >= 0 AND "paid_amount" + "credited_amount" <= "grand_total");
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "po_lines_received_range" CHECK ("received_base_qty" >= 0 AND "received_base_qty" <= "base_qty");
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "grn_lines_billed_range" CHECK ("billed_base_qty" >= 0 AND "billed_base_qty" <= "base_qty");
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "so_lines_qty_range" CHECK ("reserved_base_qty" >= 0 AND "shipped_base_qty" >= 0 AND "reserved_base_qty" + "shipped_base_qty" <= "base_qty");
ALTER TABLE "delivery_order_lines" ADD CONSTRAINT "do_lines_invoiced_range" CHECK ("invoiced_base_qty" >= 0 AND "invoiced_base_qty" <= "base_qty");
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_pos" CHECK ("amount" > 0);
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_target" CHECK ("amount" > 0 AND (("supplier_bill_id" IS NULL) <> ("sales_invoice_id" IS NULL)));
CREATE UNIQUE INDEX "supplier_bills_invoice_no_active_key" ON "supplier_bills" ("supplier_id", "supplier_invoice_no") WHERE "deleted_at" IS NULL AND "status" <> 'CANCELLED';
