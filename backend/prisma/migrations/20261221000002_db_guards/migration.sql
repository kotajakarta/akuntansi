-- Pengaman tingkat database (spec §6, §8.2). Ditulis tangan karena tidak bisa
-- diekspresikan di schema.prisma. Jaring terakhir bila validasi aplikasi kebobolan.

-- ------------------------------------------------------------
-- 1. CHECK constraint
-- ------------------------------------------------------------
ALTER TABLE "stock_balances"
  ADD CONSTRAINT "stock_balances_qty_on_hand_nonneg" CHECK ("qty_on_hand" >= 0),
  ADD CONSTRAINT "stock_balances_qty_reserved_nonneg" CHECK ("qty_reserved" >= 0),
  ADD CONSTRAINT "stock_balances_reserved_le_on_hand" CHECK ("qty_reserved" <= "qty_on_hand");

ALTER TABLE "journal_lines"
  ADD CONSTRAINT "journal_lines_one_side" CHECK (
    "debit" >= 0 AND "credit" >= 0 AND (("debit" = 0) <> ("credit" = 0))
  );

ALTER TABLE "product_uoms"
  ADD CONSTRAINT "product_uoms_conversion_factor_pos" CHECK ("conversion_factor" > 0);

ALTER TABLE "tax_rates"
  ADD CONSTRAINT "tax_rates_dpp_fraction_pos" CHECK ("dpp_numerator" > 0 AND "dpp_denominator" > 0);

ALTER TABLE "company_settings"
  ADD CONSTRAINT "company_settings_singleton" CHECK ("id" = 1);

-- ------------------------------------------------------------
-- 2. Tabel append-only: tolak UPDATE/DELETE
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION "prevent_modification"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'append-only table: % on %', TG_OP, TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER "stock_movements_append_only"
  BEFORE UPDATE OR DELETE ON "stock_movements"
  FOR EACH ROW EXECUTE FUNCTION "prevent_modification"();

CREATE TRIGGER "journal_lines_append_only"
  BEFORE UPDATE OR DELETE ON "journal_lines"
  FOR EACH ROW EXECUTE FUNCTION "prevent_modification"();

CREATE TRIGGER "audit_logs_append_only"
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW EXECUTE FUNCTION "prevent_modification"();

-- ------------------------------------------------------------
-- 3. Keunikan yang menghormati soft delete
-- ------------------------------------------------------------
CREATE UNIQUE INDEX "products_sku_active_key" ON "products" ("sku") WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "products_barcode_active_key" ON "products" ("barcode")
  WHERE "barcode" IS NOT NULL AND "deleted_at" IS NULL;
CREATE UNIQUE INDEX "categories_code_active_key" ON "categories" ("code") WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "uoms_code_active_key" ON "uoms" ("code") WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "warehouses_code_active_key" ON "warehouses" ("code") WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "price_lists_code_active_key" ON "price_lists" ("code") WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "suppliers_code_active_key" ON "suppliers" ("code") WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "customers_code_active_key" ON "customers" ("code") WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "accounts_code_active_key" ON "accounts" ("code") WHERE "deleted_at" IS NULL;
CREATE UNIQUE INDEX "cash_bank_accounts_code_active_key" ON "cash_bank_accounts" ("code") WHERE "deleted_at" IS NULL;
