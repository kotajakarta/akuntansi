import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom';
import { AppShell } from '@/components/layout/app-shell';
import { Skeleton } from '@/components/ui/primitives';
import { AuthBootstrap, PermissionRoute, ProtectedRoute } from '@/features/auth/components/auth-guards';
import { LoginPage } from '@/features/auth/pages/login-page';
import { DashboardPage } from '@/features/dashboard/pages/dashboard-page';

const CategoriesPage = lazy(() => import('@/features/master-data/categories/pages/categories-page'));
const UomsPage = lazy(() => import('@/features/master-data/uoms/pages/uoms-page'));
const PartnerCategoriesPage = lazy(() => import('@/features/master-data/partner-categories/pages/partner-categories-page'));
const WarehousesPage = lazy(() => import('@/features/master-data/warehouses/pages/warehouses-page'));
const TaxRatesPage = lazy(() => import('@/features/master-data/tax-rates/pages/tax-rates-page'));
const ProductsPage = lazy(() => import('@/features/master-data/products/pages/products-page'));
const SuppliersPage = lazy(() => import('@/features/master-data/partners/suppliers/pages/suppliers-page'));
const CustomersPage = lazy(() => import('@/features/master-data/partners/customers/pages/customers-page'));
const PriceListsPage = lazy(() => import('@/features/master-data/pricing/pages/price-lists-page'));
const CompanySettingsPage = lazy(() => import('@/features/settings/company/pages/company-settings-page'));
const UsersPage = lazy(() => import('@/features/settings/users/pages/users-page'));
const InventoryBalancesPage = lazy(() => import('@/features/inventory/pages/inventory-balances-page'));
const StockAdjustmentsPage = lazy(() => import('@/features/inventory/pages/stock-adjustments-page'));
const StockTransfersPage = lazy(() => import('@/features/inventory/pages/stock-transfers-page'));
const PurchaseOrdersPage = lazy(() => import('@/features/purchasing/pages/purchase-orders-page'));
const PurchaseOrderPrintPage = lazy(() => import('@/features/purchasing/pages/purchase-order-print-page'));
const GoodsReceiptsPage = lazy(() => import('@/features/purchasing/pages/goods-receipts-page'));
const SupplierBillsPage = lazy(() => import('@/features/purchasing/pages/supplier-bills-page'));
const SalesOrdersPage = lazy(() => import('@/features/sales/pages/sales-orders-page'));
const DeliveryOrdersPage = lazy(() => import('@/features/sales/pages/delivery-orders-page'));
const DeliveryOrderPrintPage = lazy(() => import('@/features/sales/pages/delivery-order-print-page'));
const SalesInvoicesPage = lazy(() => import('@/features/sales/pages/sales-invoices-page'));
const SalesInvoicePrintPage = lazy(() => import('@/features/sales/pages/sales-invoice-print-page'));
const SalesReturnsPage = lazy(() => import('@/features/sales/pages/sales-returns-page'));
const CashBankPage = lazy(() => import('@/features/finance/pages/cash-bank-page'));
const CoaPage = lazy(() => import('@/features/finance/pages/coa-page'));
const PaymentsPage = lazy(() => import('@/features/finance/pages/payments-page'));
const ReportsPage = lazy(() => import('@/features/reporting/pages/reports-page'));

function PageFallback(): ReactNode {
  return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

function Lazy({ children }: { children: ReactNode }): ReactNode {
  return <Suspense fallback={<PageFallback />}>{children}</Suspense>;
}

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <AppShell />,
        children: [
          { path: '/', element: <DashboardPage /> },
          {
            path: '/reports',
            element: (
              <PermissionRoute permission="reporting.read">
                <Lazy>
                  <ReportsPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/master/products',
            element: (
              <PermissionRoute permission="master.read">
                <Lazy>
                  <ProductsPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/master/categories',
            element: (
              <PermissionRoute permission="master.read">
                <Lazy>
                  <CategoriesPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/master/partner-categories',
            element: (
              <PermissionRoute permission="master.read">
                <Lazy>
                  <PartnerCategoriesPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/master/uoms',
            element: (
              <PermissionRoute permission="master.read">
                <Lazy>
                  <UomsPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/master/warehouses',
            element: (
              <PermissionRoute permission="master.read">
                <Lazy>
                  <WarehousesPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/master/suppliers',
            element: (
              <PermissionRoute permission="master.read">
                <Lazy>
                  <SuppliersPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/master/customers',
            element: (
              <PermissionRoute permission="master.read">
                <Lazy>
                  <CustomersPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/master/price-lists',
            element: (
              <PermissionRoute permission="master.read">
                <Lazy>
                  <PriceListsPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/master/tax-rates',
            element: (
              <PermissionRoute permission="master.read">
                <Lazy>
                  <TaxRatesPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/settings/company',
            element: (
              <PermissionRoute permission="settings.read">
                <Lazy>
                  <CompanySettingsPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/settings/users',
            element: (
              <PermissionRoute permission="users.read">
                <Lazy>
                  <UsersPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/inventory/balances',
            element: (
              <PermissionRoute permission="inventory.read">
                <Lazy>
                  <InventoryBalancesPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/inventory/adjustments',
            element: (
              <PermissionRoute permission="inventory.read">
                <Lazy>
                  <StockAdjustmentsPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/inventory/transfers',
            element: (
              <PermissionRoute permission="inventory.read">
                <Lazy>
                  <StockTransfersPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/purchasing/orders',
            element: (
              <PermissionRoute permission="purchasing.read">
                <Lazy>
                  <PurchaseOrdersPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/purchasing/receipts',
            element: (
              <PermissionRoute permission="purchasing.read">
                <Lazy>
                  <GoodsReceiptsPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/purchasing/bills',
            element: (
              <PermissionRoute permission="purchasing.read">
                <Lazy>
                  <SupplierBillsPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/sales/orders',
            element: (
              <PermissionRoute permission="sales.read">
                <Lazy>
                  <SalesOrdersPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/sales/deliveries',
            element: (
              <PermissionRoute permission="sales.read">
                <Lazy>
                  <DeliveryOrdersPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/sales/invoices',
            element: (
              <PermissionRoute permission="sales.read">
                <Lazy>
                  <SalesInvoicesPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/sales/returns',
            element: (
              <PermissionRoute permission="sales.read">
                <Lazy>
                  <SalesReturnsPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/finance/cash-bank',
            element: (
              <PermissionRoute permission="finance.read">
                <Lazy>
                  <CashBankPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/finance/coa',
            element: (
              <PermissionRoute permission="finance.read">
                <Lazy>
                  <CoaPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          {
            path: '/finance/payments',
            element: (
              <PermissionRoute permission="finance.read">
                <Lazy>
                  <PaymentsPage />
                </Lazy>
              </PermissionRoute>
            ),
          },
          { path: '*', element: <Navigate to="/" replace /> },
        ],
      },
      {
        path: '/purchasing/orders/:id/print',
        element: (
          <PermissionRoute permission="purchasing.read">
            <Lazy>
              <PurchaseOrderPrintPage />
            </Lazy>
          </PermissionRoute>
        ),
      },
      {
        path: '/sales/deliveries/:id/print',
        element: (
          <PermissionRoute permission="sales.read">
            <Lazy>
              <DeliveryOrderPrintPage />
            </Lazy>
          </PermissionRoute>
        ),
      },
      {
        path: '/sales/invoices/:id/print',
        element: (
          <PermissionRoute permission="sales.read">
            <Lazy>
              <SalesInvoicePrintPage />
            </Lazy>
          </PermissionRoute>
        ),
      },
    ],
  },
]);

export function AppRouter(): ReactNode {
  return (
    <AuthBootstrap>
      <RouterProvider router={router} />
    </AuthBootstrap>
  );
}
