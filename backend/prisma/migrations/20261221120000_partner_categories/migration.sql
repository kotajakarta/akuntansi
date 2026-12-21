-- Kategori partner (customer/supplier). Hanya menambah: tidak ada DROP/TRUNCATE; kolom baru nullable.

-- CreateEnum
CREATE TYPE "PartnerType" AS ENUM ('CUSTOMER', 'SUPPLIER');

-- AlterTable
ALTER TABLE "customers" ADD COLUMN     "partner_category_id" UUID;

-- AlterTable
ALTER TABLE "suppliers" ADD COLUMN     "partner_category_id" UUID;

-- CreateTable
CREATE TABLE "partner_categories" (
    "id" UUID NOT NULL,
    "type" "PartnerType" NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "updated_by_id" UUID,

    CONSTRAINT "partner_categories_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "partner_categories_type_code_idx" ON "partner_categories"("type", "code");

-- CreateIndex
CREATE INDEX "customers_partner_category_id_idx" ON "customers"("partner_category_id");

-- CreateIndex
CREATE INDEX "suppliers_partner_category_id_idx" ON "suppliers"("partner_category_id");

-- AddForeignKey
ALTER TABLE "suppliers" ADD CONSTRAINT "suppliers_partner_category_id_fkey" FOREIGN KEY ("partner_category_id") REFERENCES "partner_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customers" ADD CONSTRAINT "customers_partner_category_id_fkey" FOREIGN KEY ("partner_category_id") REFERENCES "partner_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Kode unik per tipe untuk baris aktif (pola sama dengan categories_code_active_key).
CREATE UNIQUE INDEX "partner_categories_type_code_active_key" ON "partner_categories" ("type", "code") WHERE "deleted_at" IS NULL;
