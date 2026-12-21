import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { Prisma } from '../../src/generated/prisma/client';
import { todayIn } from '../../src/common/validation/date-only';
import { StockEngine } from '../../src/modules/inventory/engine/stock-engine.service';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { seedStock } from '../helpers/inventory-fixtures';
import { createTestProduct, createTestWarehouse, softDeleteTagged, testTag } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';
import { createTestCustomer, ppnTaxRateId } from '../helpers/trade-fixtures';

describe('sales orders', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let engine: StockEngine;
  let sales: Session;
  let manager: Session;
  let purchasing: Session;
  let today: string;
  let ppnId: string;
  let pcsUomId: string;
  let dusUomId: string;
  let originalIsPkp: boolean;
  const users: string[] = [];
  const products: string[] = [];
  const warehouses: string[] = [];
  const customers: string[] = [];
  const priceLists: string[] = [];
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    engine = app.get(StockEngine);
    sales = await sessionFor(app, prisma, ['SALES'], users);
    manager = await sessionFor(app, prisma, ['MANAGER'], users);
    purchasing = await sessionFor(app, prisma, ['PURCHASING'], users);
    const setting = await prisma.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    today = todayIn(setting.timezone);
    originalIsPkp = setting.isPkp;
    ppnId = await ppnTaxRateId(prisma);
    pcsUomId = (await prisma.uom.findFirstOrThrow({ where: { code: 'PCS', deletedAt: null } })).id;
    dusUomId = (await prisma.uom.findFirstOrThrow({ where: { code: 'DUS', deletedAt: null } })).id;
  });

  afterAll(async () => {
    await prisma.companySetting.update({ where: { id: 1 }, data: { isPkp: originalIsPkp } });
    await softDeleteTagged(prisma, { products, warehouses, customers, priceLists });
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  it('SALES membuat SO tanpa unitPrice: harga dari price list customer dan PPN default perusahaan PKP; override harga butuh sales.price_override', async () => {
    await prisma.companySetting.update({ where: { id: 1 }, data: { isPkp: true } });
    const pl = await prisma.priceList.create({ data: { code: testTag(), name: 'Grosir Test', isActive: true } });
    priceLists.push(pl.id);
    const product = await createTestProduct(prisma, { sellPrice: '1500', altUoms: [{ code: 'DUS', factor: '24' }] });
    products.push(product.id);
    await prisma.priceListItem.create({
      data: { priceListId: pl.id, productId: product.id, uomId: dusUomId, minQty: new Prisma.Decimal('2'), price: new Prisma.Decimal('30000') },
    });
    const customer = await createTestCustomer(prisma, { priceListId: pl.id });
    const warehouse = await createTestWarehouse(prisma);
    customers.push(customer.id);
    warehouses.push(warehouse.id);

    const res = await http()
      .post('/api/v1/sales-orders')
      .set(auth(sales))
      .send({
        customerId: customer.id,
        warehouseId: warehouse.id,
        date: today,
        lines: [{ productId: product.id, uomId: dusUomId, qty: '2' }],
      })
      .expect(201);

    const so = res.body.data;
    expect(so.number).toMatch(new RegExp(`^SO-${today.slice(0, 4)}${today.slice(5, 7)}-\\d{4}$`));
    expect(so.priceListId).toBe(pl.id);
    // 2 * 30000 = 60000, PPN 12% * 11/12 = 6600, grandTotal = 66600
    expect(so.lines[0]).toMatchObject({ unitPrice: '30000', baseQty: '48', taxAmount: '6600', lineTotal: '66600' });
    expect(so.grandTotal).toBe('66600');

    // Override harga oleh SALES → 403; oleh MANAGER → 201
    await http()
      .post('/api/v1/sales-orders')
      .set(auth(sales))
      .send({
        customerId: customer.id,
        warehouseId: warehouse.id,
        date: today,
        lines: [{ productId: product.id, uomId: dusUomId, qty: '2', unitPrice: '28000' }],
      })
      .expect(403);

    const mgrRes = await http()
      .post('/api/v1/sales-orders')
      .set(auth(manager))
      .send({
        customerId: customer.id,
        warehouseId: warehouse.id,
        date: today,
        lines: [{ productId: product.id, uomId: dusUomId, qty: '2', unitPrice: '28000' }],
      })
      .expect(201);
    expect(mgrRes.body.data.lines[0].unitPrice).toBe('28000');
  });

  it('perusahaan non-PKP: taxRateId → 422; tanpa taxRateId → pajak 0', async () => {
    await prisma.companySetting.update({ where: { id: 1 }, data: { isPkp: false } });
    const customer = await createTestCustomer(prisma);
    const warehouse = await createTestWarehouse(prisma);
    const product = await createTestProduct(prisma, { sellPrice: '10000' });
    customers.push(customer.id);
    warehouses.push(warehouse.id);
    products.push(product.id);

    await http()
      .post('/api/v1/sales-orders')
      .set(auth(sales))
      .send({
        customerId: customer.id,
        warehouseId: warehouse.id,
        date: today,
        lines: [{ productId: product.id, uomId: pcsUomId, qty: '1', taxRateId: ppnId }],
      })
      .expect(422);

    const ok = await http()
      .post('/api/v1/sales-orders')
      .set(auth(sales))
      .send({
        customerId: customer.id,
        warehouseId: warehouse.id,
        date: today,
        lines: [{ productId: product.id, uomId: pcsUomId, qty: '2' }],
      })
      .expect(201);
    expect(ok.body.data.taxTotal).toBe('0');
    expect(ok.body.data.grandTotal).toBe('20000');
  });

  it('confirm: reserve stok; stok kurang → 422; cancel CONFIRMED melepas reserve', async () => {
    await prisma.companySetting.update({ where: { id: 1 }, data: { isPkp: false } });
    const customer = await createTestCustomer(prisma);
    const warehouse = await createTestWarehouse(prisma);
    const product = await createTestProduct(prisma, { sellPrice: '10000' });
    customers.push(customer.id);
    warehouses.push(warehouse.id);
    products.push(product.id);
    await seedStock(engine, prisma, product.id, warehouse.id, '5', '5000');

    // Stok kurang (minta 6 dari 5) → 422, status tetap DRAFT
    const big = await http()
      .post('/api/v1/sales-orders')
      .set(auth(sales))
      .send({ customerId: customer.id, warehouseId: warehouse.id, date: today, lines: [{ productId: product.id, uomId: pcsUomId, qty: '6' }] })
      .expect(201);
    await http().post(`/api/v1/sales-orders/${big.body.data.id}/confirm`).set(auth(sales)).expect(422);
    expect((await prisma.salesOrder.findUniqueOrThrow({ where: { id: big.body.data.id } })).status).toBe('DRAFT');

    // Stok cukup (minta 4) → CONFIRMED, qtyReserved 4
    const ok = await http()
      .post('/api/v1/sales-orders')
      .set(auth(sales))
      .send({ customerId: customer.id, warehouseId: warehouse.id, date: today, lines: [{ productId: product.id, uomId: pcsUomId, qty: '4' }] })
      .expect(201);
    const confirmed = await http().post(`/api/v1/sales-orders/${ok.body.data.id}/confirm`).set(auth(sales)).expect(200);
    expect(confirmed.body.data.status).toBe('CONFIRMED');
    expect(confirmed.body.data.lines[0].reservedBaseQty).toBe('4');

    const bal1 = await prisma.stockBalance.findUniqueOrThrow({ where: { productId_warehouseId: { productId: product.id, warehouseId: warehouse.id } } });
    expect(bal1.qtyReserved.toString()).toBe('4');

    // Cancel CONFIRMED → RELEASE reserve ke 0
    const cancelled = await http()
      .post(`/api/v1/sales-orders/${ok.body.data.id}/cancel`)
      .set(auth(sales))
      .send({ reason: 'Customer batal' })
      .expect(200);
    expect(cancelled.body.data.status).toBe('CANCELLED');
    const bal2 = await prisma.stockBalance.findUniqueOrThrow({ where: { productId_warehouseId: { productId: product.id, warehouseId: warehouse.id } } });
    expect(bal2.qtyReserved.toString()).toBe('0');
  });

  it('batas kredit: limit 1.000.000, invoice belum lunas 700.000, SO 400.000 → 422; gudang DAMAGED → 422; PURCHASING POST → 403', async () => {
    await prisma.companySetting.update({ where: { id: 1 }, data: { isPkp: false } });
    const customer = await createTestCustomer(prisma, { creditLimit: '1000000' });
    const warehouse = await createTestWarehouse(prisma);
    const damaged = await createTestWarehouse(prisma, { type: 'DAMAGED' });
    const product = await createTestProduct(prisma, { sellPrice: '100000' });
    customers.push(customer.id);
    warehouses.push(warehouse.id, damaged.id);
    products.push(product.id);
    await seedStock(engine, prisma, product.id, warehouse.id, '20', '50000');

    // Fixture invoice POSTED belum lunas 700.000
    await prisma.salesInvoice.create({
      data: {
        number: `INV-T-${testTag()}`,
        date: new Date(`${today}T00:00:00Z`),
        dueDate: new Date(`${today}T00:00:00Z`),
        customerId: customer.id,
        status: 'POSTED',
        paymentStatus: 'UNPAID',
        subtotal: new Prisma.Decimal('700000'),
        grandTotal: new Prisma.Decimal('700000'),
      },
    });

    const so = await http()
      .post('/api/v1/sales-orders')
      .set(auth(sales))
      .send({ customerId: customer.id, warehouseId: warehouse.id, date: today, lines: [{ productId: product.id, uomId: pcsUomId, qty: '4' }] })
      .expect(201);
    await http().post(`/api/v1/sales-orders/${so.body.data.id}/confirm`).set(auth(sales)).expect(422);

    // Gudang DAMAGED → 422
    await http()
      .post('/api/v1/sales-orders')
      .set(auth(sales))
      .send({ customerId: customer.id, warehouseId: damaged.id, date: today, lines: [{ productId: product.id, uomId: pcsUomId, qty: '1' }] })
      .expect(422);

    // PURCHASING POST → 403
    await http().post('/api/v1/sales-orders').set(auth(purchasing)).send({}).expect(403);
  });
});
