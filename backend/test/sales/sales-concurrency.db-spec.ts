import { UnprocessableEntityException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { todayIn } from '../../src/common/validation/date-only';
import { StockEngine } from '../../src/modules/inventory/engine/stock-engine.service';
import { DeliveryOrdersService } from '../../src/modules/sales/delivery-orders/delivery-orders.service';
import { SalesOrdersService } from '../../src/modules/sales/sales-orders/sales-orders.service';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { seedStock } from '../helpers/inventory-fixtures';
import { createTestProduct, createTestWarehouse, softDeleteTagged } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';
import { createTestCustomer } from '../helpers/trade-fixtures';

describe('sales concurrency', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let engine: StockEngine;
  let soService: SalesOrdersService;
  let doService: DeliveryOrdersService;
  let sales: Session;
  let today: string;
  let pcsUomId: string;
  let originalIsPkp: boolean;
  const users: string[] = [];
  const products: string[] = [];
  const warehouses: string[] = [];
  const customers: string[] = [];

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    engine = app.get(StockEngine);
    soService = app.get(SalesOrdersService);
    doService = app.get(DeliveryOrdersService);
    sales = await sessionFor(app, prisma, ['SALES'], users);
    const setting = await prisma.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    today = todayIn(setting.timezone);
    originalIsPkp = setting.isPkp;
    await prisma.companySetting.update({ where: { id: 1 }, data: { isPkp: false } });
    pcsUomId = (await prisma.uom.findFirstOrThrow({ where: { code: 'PCS', deletedAt: null } })).id;
  });

  afterAll(async () => {
    await prisma.companySetting.update({ where: { id: 1 }, data: { isPkp: originalIsPkp } });
    await softDeleteTagged(prisma, { products, warehouses, customers });
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  it('dua SO customer sama (limit 1.000.000, masing-masing 600.000) dikonfirmasi paralel → tepat satu sukses', async () => {
    const customer = await createTestCustomer(prisma, { creditLimit: '1000000' });
    const warehouse = await createTestWarehouse(prisma);
    const product = await createTestProduct(prisma, { sellPrice: '100000' });
    customers.push(customer.id);
    warehouses.push(warehouse.id);
    products.push(product.id);
    await seedStock(engine, prisma, product.id, warehouse.id, '50', '50000');

    const authUser = { id: sales.id, username: sales.username, fullName: 'Sales', roles: ['SALES' as const] };
    const so1 = await soService.create(
      { customerId: customer.id, warehouseId: warehouse.id, date: today, lines: [{ productId: product.id, uomId: pcsUomId, qty: '6' }] },
      authUser,
    );
    const so2 = await soService.create(
      { customerId: customer.id, warehouseId: warehouse.id, date: today, lines: [{ productId: product.id, uomId: pcsUomId, qty: '6' }] },
      authUser,
    );

    const results = await Promise.allSettled([soService.confirm(so1.id), soService.confirm(so2.id)]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const fail = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(fail).toHaveLength(1);
    expect(fail[0]?.reason).toBeInstanceOf(UnprocessableEntityException);
  });

  it('5 SO @3 dari stok 10 dikonfirmasi paralel → tepat 3 sukses; qtyReserved akhir 9', async () => {
    const customer = await createTestCustomer(prisma, { creditLimit: '0' });
    const warehouse = await createTestWarehouse(prisma);
    const product = await createTestProduct(prisma, { sellPrice: '1000' });
    customers.push(customer.id);
    warehouses.push(warehouse.id);
    products.push(product.id);
    await seedStock(engine, prisma, product.id, warehouse.id, '10', '500');

    const authUser = { id: sales.id, username: sales.username, fullName: 'Sales', roles: ['SALES' as const] };
    const ids: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const so = await soService.create(
        { customerId: customer.id, warehouseId: warehouse.id, date: today, lines: [{ productId: product.id, uomId: pcsUomId, qty: '3' }] },
        authUser,
      );
      ids.push(so.id);
    }

    const results = await Promise.allSettled(ids.map((id) => soService.confirm(id)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(3);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(2);

    const bal = await prisma.stockBalance.findUniqueOrThrow({ where: { productId_warehouseId: { productId: product.id, warehouseId: warehouse.id } } });
    expect(bal.qtyReserved.toString()).toBe('9');
  });

  it('dua DO masing-masing 6 dari sisa 10 di-post paralel → satu sukses; shippedBaseQty 6; qtyReserved tidak negatif', async () => {
    const customer = await createTestCustomer(prisma, { creditLimit: '0' });
    const warehouse = await createTestWarehouse(prisma);
    const product = await createTestProduct(prisma, { sellPrice: '1000' });
    customers.push(customer.id);
    warehouses.push(warehouse.id);
    products.push(product.id);
    await seedStock(engine, prisma, product.id, warehouse.id, '10', '500');

    const authUser = { id: sales.id, username: sales.username, fullName: 'Sales', roles: ['SALES' as const] };
    const so = await soService.create(
      { customerId: customer.id, warehouseId: warehouse.id, date: today, lines: [{ productId: product.id, uomId: pcsUomId, qty: '10' }] },
      authUser,
    );
    await soService.confirm(so.id);
    const soLineId = so.lines[0]!.id;

    const do1 = await doService.create({ salesOrderId: so.id, date: today, lines: [{ salesOrderLineId: soLineId, qty: '6' }] });
    const do2 = await doService.create({ salesOrderId: so.id, date: today, lines: [{ salesOrderLineId: soLineId, qty: '6' }] });

    const results = await Promise.allSettled([doService.post(do1.id), doService.post(do2.id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const fail = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(fail).toHaveLength(1);
    expect(fail[0]?.reason).toBeInstanceOf(UnprocessableEntityException);

    const line = await prisma.salesOrderLine.findUniqueOrThrow({ where: { id: soLineId } });
    expect([line.shippedBaseQty.toString(), line.reservedBaseQty.toString()]).toEqual(['6', '4']);
    const bal = await prisma.stockBalance.findUniqueOrThrow({ where: { productId_warehouseId: { productId: product.id, warehouseId: warehouse.id } } });
    expect([bal.qtyOnHand.toString(), bal.qtyReserved.toString()]).toEqual(['4', '4']);
  });
});
