import {
  ArrowLeftRight,
  BarChart3,
  Boxes,
  Building2,
  ClipboardCheck,
  CreditCard,
  FileSpreadsheet,
  FileText,
  FolderTree,
  LayoutDashboard,
  Package,
  Percent,
  Receipt,
  RotateCcw,
  Ruler,
  Settings,
  ShoppingCart,
  Tags,
  Truck,
  Users,
  Wallet,
  Warehouse,
  type LucideIcon,
} from 'lucide-react';
import type { Permission } from '@/lib/permissions';

export type NavItem = {
  label: string;
  to: string;
  icon: LucideIcon;
  permission?: Permission;
};

export type NavGroup = {
  title: string;
  items: NavItem[];
};

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    title: 'Ringkasan',
    items: [
      { label: 'Dashboard', to: '/', icon: LayoutDashboard },
      { label: 'Laporan & Export', to: '/reports', icon: BarChart3, permission: 'reporting.read' },
    ],
  },
  {
    title: 'Master Data',
    items: [
      { label: 'Produk', to: '/master/products', icon: Package, permission: 'master.read' },
      { label: 'Kategori', to: '/master/categories', icon: FolderTree, permission: 'master.read' },
      { label: 'Satuan (UOM)', to: '/master/uoms', icon: Ruler, permission: 'master.read' },
      { label: 'Gudang', to: '/master/warehouses', icon: Warehouse, permission: 'master.read' },
      { label: 'Supplier', to: '/master/suppliers', icon: Building2, permission: 'master.read' },
      { label: 'Customer', to: '/master/customers', icon: Users, permission: 'master.read' },
      { label: 'Daftar Harga', to: '/master/price-lists', icon: Tags, permission: 'master.read' },
      { label: 'Tarif Pajak', to: '/master/tax-rates', icon: Percent, permission: 'master.read' },
    ],
  },
  {
    title: 'Persediaan',
    items: [
      { label: 'Saldo & Kartu Stok', to: '/inventory/balances', icon: Boxes, permission: 'inventory.read' },
      { label: 'Stock Opname', to: '/inventory/adjustments', icon: ClipboardCheck, permission: 'inventory.read' },
      { label: 'Transfer Gudang', to: '/inventory/transfers', icon: ArrowLeftRight, permission: 'inventory.read' },
    ],
  },
  {
    title: 'Pembelian',
    items: [
      { label: 'Purchase Order', to: '/purchasing/orders', icon: ShoppingCart, permission: 'purchasing.read' },
      { label: 'Penerimaan (GRN)', to: '/purchasing/receipts', icon: Truck, permission: 'purchasing.read' },
      { label: 'Tagihan Supplier', to: '/purchasing/bills', icon: Receipt, permission: 'purchasing.read' },
    ],
  },
  {
    title: 'Penjualan',
    items: [
      { label: 'Sales Order', to: '/sales/orders', icon: FileSpreadsheet, permission: 'sales.read' },
      { label: 'Surat Jalan', to: '/sales/deliveries', icon: Truck, permission: 'sales.read' },
      { label: 'Invoice Penjualan', to: '/sales/invoices', icon: FileText, permission: 'sales.read' },
      { label: 'Retur Penjualan', to: '/sales/returns', icon: RotateCcw, permission: 'sales.read' },
    ],
  },
  {
    title: 'Keuangan',
    items: [
      { label: 'Kas & Bank', to: '/finance/cash-bank', icon: Wallet, permission: 'finance.read' },
      { label: 'Pembayaran AP/AR', to: '/finance/payments', icon: CreditCard, permission: 'finance.read' },
    ],
  },
  {
    title: 'Pengaturan',
    items: [
      { label: 'Perusahaan', to: '/settings/company', icon: Settings, permission: 'settings.read' },
      { label: 'Pengguna', to: '/settings/users', icon: Users, permission: 'users.read' },
    ],
  },
];

export const ROUTE_LABELS: Readonly<Record<string, string>> = Object.fromEntries(
  NAV_GROUPS.flatMap((g) => g.items.map((item) => [item.to, item.label])),
);
