import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { todayIn } from '../../src/common/validation/date-only';
import { StockEngine } from '../../src/modules/inventory/engine/stock-engine.service';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { seedStock } from '../helpers/inventory-fixtures';
import { createTestProduct, createTestWarehouse, softDeleteTagged } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';
import { confirmedSalesOrder, createTestCustomer } from '../helpers/trade-fixtures';

describe('delivery orders', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let engine: StockEngine;
  let sales: Session;
  let warehouseUser: Session;
  let today: string;
  let pcsUomId: string;
  let originalIsPkp: boolean;
  const users: string[] = [];
  const products: string[] = [];
  const warehouses: string[] = [];
  const customers: string[] = [];
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    engine = app.get(StockEngine);
    sales = await sessionFor(app, prisma, ['SALES'], users);
    warehouseUser = await sessionFor(app, prisma, ['WAREHOUSE'], users);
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

  const makeConfirmed = async (qty = '10', stock = '10', cost = '1500') => {
    const customer = await createTestCustomer(prisma);
    const warehouse = await createTestWarehouse(prisma);
    const product = await createTestProduct(prisma, { sellPrice: '3000' });
    customers.push(customer.id);
    warehouses.push(warehouse.id);
    products.push(product.id);
    await seedStock(engine, prisma, product.id, warehouse.id, stock, cost);
    const so = await confirmedSalesOrder(app, sales, {
      customerId: customer.id,
      warehouseId: warehouse.id,
      date: today,
      lines: [{ productId: product.id, uomId: pcsUomId, qty }],
    });
    return { customer, warehouse, product, so };
  };

  it('kirim parsial: onHand & reserved turun, unitCost DO = avg saat kirim, SO PARTIALLY_SHIPPED, jurnal D COGS / K INVENTORY; kirim sisa → SHIPPED', async () => {
    const { warehouse, product, so } = await makeConfirmed('10', '10', '1500');
    const soLineId = so.lines[0]!.id;

    const do1 = await http()
      .post('/api/v1/delivery-orders')
      .set(auth(warehouseUser))
      .send({
        salesOrderId: so.id,
        date: today,
        vehicleNo: 'B 1234 XY',
        driverName: 'Budi',
        lines: [{ salesOrderLineId: soLineId, qty: '4' }],
      })
      .expect(201);
    expect(do1.body.data.number).toMatch(new RegExp(`^DO-${today.slice(0, 4)}${today.slice(5, 7)}-\\d{4}$`));
    expect(do1.body.data.shippingAddress).toBe(so.customer.address);

    const posted1 = await http().post(`/api/v1/delivery-orders/${do1.body.data.id}/post`).set(auth(warehouseUser)).expect(200);
    expect(posted1.body.data.status).toBe('POSTED');
    expect(posted1.body.data.lines[0].unitCost).toBe('1500');

    const bal1 = await prisma.stockBalance.findUniqueOrThrow({ where: { productId_warehouseId: { productId: product.id, warehouseId: warehouse.id } } });
    expect([bal1.qtyOnHand.toString(), bal1.qtyReserved.toString()]).toEqual(['6', '6']);
    expect((await prisma.salesOrder.findUniqueOrThrow({ where: { id: so.id } })).status).toBe('PARTIALLY_SHIPPED');

    const journal = await prisma.journalEntry.findFirstOrThrow({
      where: { source: 'DELIVERY_ORDER', refId: do1.body.data.id },
      include: { lines: { include: { account: true } } },
    });
    expect(journal.lines.map((l) => [l.account.code, l.debit.toString(), l.credit.toString()]).sort()).toEqual([
      ['1-1400', '0', '6000'],
      ['5-1000', '6000', '0'],
    ]);

    // Qty melebihi sisa reservasi (minta 7 dari sisa 6) → 422, stok tetap 6/6
    const over = await http()
      .post('/api/v1/delivery-orders')
      .set(auth(warehouseUser))
      .send({ salesOrderId: so.id, date: today, lines: [{ salesOrderLineId: soLineId, qty: '7' }] })
      .expect(201);
    await http().post(`/api/v1/delivery-orders/${over.body.data.id}/post`).set(auth(warehouseUser)).expect(422);

    // Kirim sisa 6 → SO SHIPPED
    const do2 = await http()
      .post('/api/v1/delivery-orders')
      .set(auth(warehouseUser))
      .send({ salesOrderId: so.id, date: today, lines: [{ salesOrderLineId: soLineId, qty: '6' }] })
      .expect(201);
    await http().post(`/api/v1/delivery-orders/${do2.body.data.id}/post`).set(auth(warehouseUser)).expect(200);
    expect((await prisma.salesOrder.findUniqueOrThrow({ where: { id: so.id } })).status).toBe('SHIPPED');

    // DO baru pada SO SHIPPED → 409; cancel SO SHIPPED → 409
    await http()
      .post('/api/v1/delivery-orders')
      .set(auth(warehouseUser))
      .send({ salesOrderId: so.id, date: today, lines: [{ salesOrderLineId: soLineId, qty: '1' }] })
      .expect(409);
    await http().post(`/api/v1/sales-orders/${so.id}/cancel`).set(auth(sales)).send({ reason: 'Batal' }).expect(409);
  });

  it('cancel SO PARTIALLY_SHIPPED melepas reservasi sisa saja; SALES POST /delivery-orders → 403', async () => {
    const { warehouse, product, so } = await makeConfirmed('10', '10', '1000');
    const do1 = await http()
      .post('/api/v1/delivery-orders')
      .set(auth(warehouseUser))
      .send({ salesOrderId: so.id, date: today, lines: [{ salesOrderLineId: so.lines[0]!.id, qty: '3' }] })
      .expect(201);
    await http().post(`/api/v1/delivery-orders/${do1.body.data.id}/post`).set(auth(warehouseUser)).expect(200);

    await http().post(`/api/v1/sales-orders/${so.id}/cancel`).set(auth(sales)).send({ reason: 'Sisa batal' }).expect(200);
    const bal = await prisma.stockBalance.findUniqueOrThrow({ where: { productId_warehouseId: { productId: product.id, warehouseId: warehouse.id } } });
    expect([bal.qtyOnHand.toString(), bal.qtyReserved.toString()]).toEqual(['7', '0']);

    await http().post('/api/v1/delivery-orders').set(auth(sales)).send({}).expect(403);
  });
});
