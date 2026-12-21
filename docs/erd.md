# ERD — Mini-ERP

Sumber kebenaran: `backend/prisma/schema.prisma`. Diagram ini hanya menampilkan kunci dan relasi.
Kolom audit (`created_at`, `updated_at`, `deleted_at`, `created_by_id`, `updated_by_id`) tidak digambar.

## 1. Identitas & Pengaturan

```mermaid
erDiagram
  COMPANY_SETTINGS }o--o| TAX_RATES : "default_tax_rate_id"
  USERS ||--o{ REFRESH_TOKENS : "user_id"
  DOCUMENT_NUMBER_FORMATS ||--o{ DOCUMENT_SEQUENCES : "doc_type"

  COMPANY_SETTINGS {
    int id PK "selalu 1"
    string name
    string npwp
    string nitku
    bool is_pkp
    enum environment
  }
  USERS {
    uuid id PK
    string username UK
    string email UK
    enum_array roles
  }
  REFRESH_TOKENS {
    uuid id PK
    uuid user_id FK
    string token_hash UK
    uuid family_id
  }
  AUDIT_LOGS {
    uuid id PK
    uuid actor_id
    string entity_type
    string entity_id
    jsonb before
    jsonb after
  }
  DOCUMENT_NUMBER_FORMATS {
    enum doc_type PK
    string prefix
    int padding
  }
  DOCUMENT_SEQUENCES {
    enum doc_type PK
    char6 period PK
    int last_number
  }
  TAX_RATES {
    uuid id PK
    string code UK
    decimal rate_percent
    int dpp_numerator
    int dpp_denominator
  }
```

## 2. Master Data

```mermaid
erDiagram
  CATEGORIES ||--o{ CATEGORIES : "parent_id"
  CATEGORIES ||--o{ PRODUCTS : "category_id"
  UOMS ||--o{ PRODUCTS : "base_uom_id"
  PRODUCTS ||--o{ PRODUCT_UOMS : "product_id"
  UOMS ||--o{ PRODUCT_UOMS : "uom_id"
  PRICE_LISTS ||--o{ PRICE_LIST_ITEMS : "price_list_id"
  PRODUCTS ||--o{ PRICE_LIST_ITEMS : "product_id"
  UOMS ||--o{ PRICE_LIST_ITEMS : "uom_id"
  PRICE_LISTS ||--o{ CUSTOMERS : "price_list_id"

  PRODUCTS {
    uuid id PK
    string sku "unik bila aktif"
    uuid base_uom_id FK
    decimal avg_cost
    decimal sell_price
    decimal min_stock
  }
  PRODUCT_UOMS {
    uuid id PK
    uuid product_id FK
    uuid uom_id FK
    decimal conversion_factor
  }
  PRICE_LIST_ITEMS {
    uuid id PK
    uuid price_list_id FK
    uuid product_id FK
    uuid uom_id FK
    decimal min_qty
    decimal price
  }
  WAREHOUSES {
    uuid id PK
    string code
    enum type "NORMAL|DAMAGED"
  }
  SUPPLIERS {
    uuid id PK
    string code
    enum tax_id_type
    string tax_id_number
    bool is_pkp
    int payment_term_days
  }
  CUSTOMERS {
    uuid id PK
    string code
    bool is_pkp
    decimal credit_limit
    uuid price_list_id FK
  }
```

## 3. Inventory

```mermaid
erDiagram
  PRODUCTS ||--o{ STOCK_BALANCES : "product_id"
  WAREHOUSES ||--o{ STOCK_BALANCES : "warehouse_id"
  PRODUCTS ||--o{ STOCK_MOVEMENTS : "product_id"
  WAREHOUSES ||--o{ STOCK_MOVEMENTS : "warehouse_id"
  WAREHOUSES ||--o{ STOCK_ADJUSTMENTS : "warehouse_id"
  STOCK_ADJUSTMENTS ||--|{ STOCK_ADJUSTMENT_LINES : ""
  WAREHOUSES ||--o{ STOCK_TRANSFERS : "from/to_warehouse_id"
  STOCK_TRANSFERS ||--|{ STOCK_TRANSFER_LINES : ""

  STOCK_BALANCES {
    uuid id PK
    uuid product_id UK
    uuid warehouse_id UK
    decimal qty_on_hand "CHECK >= 0"
    decimal qty_reserved "CHECK <= on_hand"
  }
  STOCK_MOVEMENTS {
    uuid id PK
    enum type
    decimal qty_change
    decimal qty_on_hand_after
    decimal unit_cost
    decimal avg_cost_after
    enum ref_type
    uuid ref_id
    string ref_number
  }
  STOCK_ADJUSTMENTS {
    uuid id PK
    string number UK
    enum status "DRAFT..APPROVED"
  }
  STOCK_TRANSFERS {
    uuid id PK
    string number UK
    enum status "DRAFT|IN_TRANSIT|RECEIVED"
  }
```

`stock_movements` append-only (trigger). `stock_movements.ref_type + ref_id` menunjuk dokumen sumber (GRN, DO, retur, adjustment, transfer, SO untuk reserve/release).

## 4. Purchasing

```mermaid
erDiagram
  SUPPLIERS ||--o{ PURCHASE_ORDERS : ""
  PURCHASE_ORDERS ||--|{ PURCHASE_ORDER_LINES : ""
  PURCHASE_ORDERS ||--o{ GOODS_RECEIPTS : ""
  GOODS_RECEIPTS ||--|{ GOODS_RECEIPT_LINES : ""
  PURCHASE_ORDER_LINES ||--o{ GOODS_RECEIPT_LINES : "purchase_order_line_id"
  SUPPLIERS ||--o{ SUPPLIER_BILLS : ""
  PURCHASE_ORDERS ||--o{ SUPPLIER_BILLS : "opsional"
  SUPPLIER_BILLS ||--|{ SUPPLIER_BILL_LINES : ""
  GOODS_RECEIPT_LINES ||--o{ SUPPLIER_BILL_LINES : "3-way match"

  PURCHASE_ORDERS {
    uuid id PK
    string number UK
    enum status
    decimal grand_total
  }
  PURCHASE_ORDER_LINES {
    uuid id PK
    decimal qty
    decimal base_qty
    decimal unit_price
    decimal tax_amount
    decimal received_base_qty
  }
  GOODS_RECEIPT_LINES {
    uuid id PK
    decimal base_qty
    decimal unit_cost
    decimal billed_base_qty
  }
  SUPPLIER_BILLS {
    uuid id PK
    string number UK
    string tax_invoice_no
    enum payment_status
    decimal paid_amount
  }
```

## 5. Sales

```mermaid
erDiagram
  CUSTOMERS ||--o{ SALES_ORDERS : ""
  SALES_ORDERS ||--|{ SALES_ORDER_LINES : ""
  SALES_ORDERS ||--o{ DELIVERY_ORDERS : ""
  DELIVERY_ORDERS ||--|{ DELIVERY_ORDER_LINES : ""
  SALES_ORDER_LINES ||--o{ DELIVERY_ORDER_LINES : "sales_order_line_id"
  CUSTOMERS ||--o{ SALES_INVOICES : ""
  SALES_INVOICES ||--|{ SALES_INVOICE_LINES : ""
  DELIVERY_ORDER_LINES ||--o{ SALES_INVOICE_LINES : ""
  SALES_INVOICES ||--o{ SALES_RETURNS : ""
  SALES_RETURNS ||--|{ SALES_RETURN_LINES : ""
  SALES_INVOICE_LINES ||--o{ SALES_RETURN_LINES : ""
  WAREHOUSES ||--o{ SALES_RETURN_LINES : "GOOD→asal, DAMAGED→gudang rusak"

  SALES_ORDERS {
    uuid id PK
    string number UK
    enum status
  }
  SALES_ORDER_LINES {
    uuid id PK
    decimal base_qty
    decimal reserved_base_qty
    decimal shipped_base_qty
  }
  DELIVERY_ORDER_LINES {
    uuid id PK
    decimal base_qty
    decimal unit_cost "HPP dibekukan"
  }
  SALES_INVOICES {
    uuid id PK
    string number UK
    decimal dpp_total
    decimal tax_total
    string tax_invoice_no
    enum payment_status
  }
  SALES_RETURN_LINES {
    uuid id PK
    enum condition
    uuid warehouse_id FK
  }
```

## 6. Finance & Akuntansi

```mermaid
erDiagram
  ACCOUNTS ||--o{ ACCOUNTS : "parent_id"
  ACCOUNTS ||--o{ ACCOUNT_MAPPINGS : ""
  ACCOUNTS ||--o{ CASH_BANK_ACCOUNTS : ""
  CASH_BANK_ACCOUNTS ||--o{ PAYMENTS : ""
  PAYMENTS ||--|{ PAYMENT_ALLOCATIONS : ""
  SUPPLIER_BILLS ||--o{ PAYMENT_ALLOCATIONS : ""
  SALES_INVOICES ||--o{ PAYMENT_ALLOCATIONS : ""
  FISCAL_PERIODS ||--o{ JOURNAL_ENTRIES : ""
  JOURNAL_ENTRIES ||--|{ JOURNAL_LINES : ""
  ACCOUNTS ||--o{ JOURNAL_LINES : ""
  JOURNAL_ENTRIES |o--o| JOURNAL_ENTRIES : "reversal_of_id"

  ACCOUNTS {
    uuid id PK
    string code
    enum type
    enum normal_balance
    bool is_postable
  }
  ACCOUNT_MAPPINGS {
    enum key PK
    uuid account_id FK
  }
  FISCAL_PERIODS {
    uuid id PK
    int year UK
    int month UK
    enum status
  }
  JOURNAL_ENTRIES {
    uuid id PK
    string number UK
    enum source
    uuid ref_id
    enum status
  }
  JOURNAL_LINES {
    uuid id PK
    decimal debit
    decimal credit "CHECK satu sisi"
  }
  PAYMENTS {
    uuid id PK
    string number UK
    enum direction
    decimal amount
  }
```

## Jurnal otomatis (spec §8.1)

| Kejadian | Debit | Kredit |
|---|---|---|
| GRN disahkan | Persediaan | Barang Diterima Belum Ditagih (GRNI) |
| Tagihan supplier | GRNI (+ selisih harga ke Persediaan/HPP), PPN Masukan | Hutang Usaha |
| Bayar supplier | Hutang Usaha | Kas/Bank |
| Surat jalan | HPP | Persediaan |
| Invoice penjualan | Piutang Usaha, Potongan Penjualan | Penjualan, PPN Keluaran |
| Terima pembayaran | Kas/Bank | Piutang Usaha |
| Retur penjualan | Retur Penjualan, PPN Keluaran | Piutang Usaha |
| Retur — barang kembali | Persediaan | HPP |
| Adjustment (+/−) | Persediaan / Selisih Persediaan | Selisih Persediaan / Persediaan |
| Transfer gudang | — | — |
