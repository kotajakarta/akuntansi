import {
  ArrowLeftRight,
  BarChart3,
  BookOpen,
  Boxes,
  Building2,
  ClipboardCheck,
  Contact,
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
import type { TranslationKey } from '@/lib/i18n/translations';
import type { Permission } from '@/lib/permissions';

export type NavItem = {
  labelKey: TranslationKey;
  to: string;
  icon: LucideIcon;
  permission?: Permission;
};

export type NavGroup = {
  titleKey: TranslationKey;
  items: NavItem[];
};

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    titleKey: 'nav.group.overview',
    items: [
      { labelKey: 'nav.dashboard', to: '/', icon: LayoutDashboard },
      { labelKey: 'nav.reports', to: '/reports', icon: BarChart3, permission: 'reporting.read' },
    ],
  },
  {
    titleKey: 'nav.group.master',
    items: [
      { labelKey: 'nav.products', to: '/master/products', icon: Package, permission: 'master.read' },
      { labelKey: 'nav.categories', to: '/master/categories', icon: FolderTree, permission: 'master.read' },
      { labelKey: 'nav.uoms', to: '/master/uoms', icon: Ruler, permission: 'master.read' },
      { labelKey: 'nav.warehouses', to: '/master/warehouses', icon: Warehouse, permission: 'master.read' },
      { labelKey: 'nav.suppliers', to: '/master/suppliers', icon: Building2, permission: 'master.read' },
      { labelKey: 'nav.customers', to: '/master/customers', icon: Users, permission: 'master.read' },
      { labelKey: 'nav.partnerCategories', to: '/master/partner-categories', icon: Contact, permission: 'master.read' },
      { labelKey: 'nav.priceLists', to: '/master/price-lists', icon: Tags, permission: 'master.read' },
      { labelKey: 'nav.taxRates', to: '/master/tax-rates', icon: Percent, permission: 'master.read' },
    ],
  },
  {
    titleKey: 'nav.group.inventory',
    items: [
      { labelKey: 'nav.balances', to: '/inventory/balances', icon: Boxes, permission: 'inventory.read' },
      { labelKey: 'nav.adjustments', to: '/inventory/adjustments', icon: ClipboardCheck, permission: 'inventory.read' },
      { labelKey: 'nav.transfers', to: '/inventory/transfers', icon: ArrowLeftRight, permission: 'inventory.read' },
    ],
  },
  {
    titleKey: 'nav.group.purchasing',
    items: [
      { labelKey: 'nav.purchaseOrders', to: '/purchasing/orders', icon: ShoppingCart, permission: 'purchasing.read' },
      { labelKey: 'nav.goodsReceipts', to: '/purchasing/receipts', icon: Truck, permission: 'purchasing.read' },
      { labelKey: 'nav.supplierBills', to: '/purchasing/bills', icon: Receipt, permission: 'purchasing.read' },
    ],
  },
  {
    titleKey: 'nav.group.sales',
    items: [
      { labelKey: 'nav.salesOrders', to: '/sales/orders', icon: FileSpreadsheet, permission: 'sales.read' },
      { labelKey: 'nav.deliveryOrders', to: '/sales/deliveries', icon: Truck, permission: 'sales.read' },
      { labelKey: 'nav.salesInvoices', to: '/sales/invoices', icon: FileText, permission: 'sales.read' },
      { labelKey: 'nav.salesReturns', to: '/sales/returns', icon: RotateCcw, permission: 'sales.read' },
    ],
  },
  {
    titleKey: 'nav.group.finance',
    items: [
      { labelKey: 'nav.cashBank', to: '/finance/cash-bank', icon: Wallet, permission: 'finance.read' },
      { labelKey: 'nav.payments', to: '/finance/payments', icon: CreditCard, permission: 'finance.read' },
      { labelKey: 'nav.coa', to: '/finance/coa', icon: BookOpen, permission: 'finance.read' },
    ],
  },
  {
    titleKey: 'nav.group.settings',
    items: [
      { labelKey: 'nav.company', to: '/settings/company', icon: Settings, permission: 'settings.read' },
      { labelKey: 'nav.users', to: '/settings/users', icon: Users, permission: 'users.read' },
    ],
  },
];

export const ROUTE_LABEL_KEYS: Readonly<Record<string, TranslationKey>> = Object.fromEntries(
  NAV_GROUPS.flatMap((g) => g.items.map((item) => [item.to, item.labelKey])),
);
