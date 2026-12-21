import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { Prisma } from '../../src/generated/prisma/client';
import { todayIn } from '../../src/common/validation/date-only';
import { StockEngine } from '../../src/modules/inventory/engine/stock-engine.service';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { seedStock } from '../helpers/inventory-fixtures';
import { createTestProduct, createTestWarehouse, softDeleteTagged } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';
import { confirmedSalesOrder, createTestCustomer } from '../helpers/trade-fixtures';

describe('sales returns', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let engine: StockEngine;
  let sales: Session;
  let warehouseUser: Session;
  let finance: Session;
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
    finance = await sessionFor(app, prisma, ['FINANCE'], users);
    const setting = await prisma.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    today = todayIn(setting.timezone);
    originalIsPkp = setting.isPkp;
    await prisma.companySetting.update({ where: { id: 1 }, data: { isPkp: true } });
    pcsUomId = (await prisma.uom.findFirstOrThrow({ where: { code: 'PCS', deletedAt: null } })).id;
  });

  afterAll(async () => {
    await prisma.companySetting.update({ where: { id: 1 }, data: { isPkp: originalIsPkp } });
    await softDeleteTagged(prisma, { products, warehouses, customers });
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  const makeInvoiced = async (qty = '3', sellPrice = '3333.3333', cost = '1000') => {
    const customer = await createTestCustomer(prisma);
    const warehouse = await createTestWarehouse(prisma);
    const damagedWh = await createTestWarehouse(prisma, { type: 'DAMAGED' });
    const product = await createTestProduct(prisma, { sellPrice });
    customers.push(customer.id);
    warehouses.push(warehouse.id, damagedWh.id);
    products.push(product.id);
    await seedStock(engine, prisma, product.id, warehouse.id, qty, cost);

    const so = await confirmedSalesOrder(app, sales, {
      customerId: customer.id,
      warehouseId: warehouse.id,
      date: today,
      lines: [{ productId: product.id, uomId: pcsUomId, qty }],
    });
    const doRes = await http()
      .post('/api/v1/delivery-orders')
      .set(auth(warehouseUser))
      .send({ salesOrderId: so.id, date: today, lines: [{ salesOrderLineId: so.lines[0]!.id, qty }] })
      .expect(201);
    const postedDo = await http().post(`/api/v1/delivery-orders/${doRes.body.data.id}/post`).set(auth(warehouseUser)).expect(200);
    const invRes = await http()
      .post('/api/v1/sales-invoices')
      .set(auth(finance))
      .send({ salesOrderId: so.id, date: today, lines: [{ deliveryOrderLineId: postedDo.body.data.lines[0].id, qty }] })
      .expect(201);
    const postedInv = await http().post(`/api/v1/sales-invoices/${invRes.body.data.id}/post`).set(auth(finance)).expect(200);
    return { customer, warehouse, damagedWh, product, invoice: postedInv.body.data };
  };

  it('retur GOOD 1 lalu 2 sisanya: stok kembali pada HPP DO (bukan avg baru), total 2 retur = invoice persis, status PAID, retur ke-3 → 422', async () => {
    const { warehouse, product, invoice } = await makeInvoiced('3', '3333.3333', '1000');
    const invLineId = invoice.lines[0].id as string;

    // Ubah avgCost produk lewat stok masuk baru (5 @ 5000 → avg menjadi 5000 karena stok awal habis)
    await seedStock(engine, prisma, product.id, warehouse.id, '5', '5000');

    // Retur 1 GOOD
    const sr1 = await http()
      .post('/api/v1/sales-returns')
      .set(auth(sales))
      .send({
        salesInvoiceId: invoice.id,
        date: today,
        reason: 'Barang tidak sesuai',
        lines: [{ salesInvoiceLineId: invLineId, qty: '1', condition: 'GOOD' }],
      })
      .expect(201);
    expect(sr1.body.data.number).toMatch(new RegExp(`^SR-${today.slice(0, 4)}${today.slice(5, 7)}-\\d{4}$`));
    expect(sr1.body.data.lines[0].unitCost).toBe('1000');

    const posted1 = await http().post(`/api/v1/sales-returns/${sr1.body.data.id}/post`).set(auth(sales)).expect(200);
    expect(posted1.body.data.status).toBe('POSTED');

    // Movement IN harus memakai unitCost 1000 (HPP DO), bukan 5000
    const mov = await prisma.stockMovement.findFirstOrThrow({ where: { refType: 'SALES_RETURN', refId: sr1.body.data.id } });
    expect(mov.unitCost.toString()).toBe('1000');
    expect(mov.warehouseId).toBe(warehouse.id);

    // Jurnal seimbang
    const j1 = await prisma.journalEntry.findFirstOrThrow({
      where: { source: 'SALES_RETURN', refId: sr1.body.data.id },
      include: { lines: true },
    });
    const d1 = j1.lines.reduce((s, l) => s.add(l.debit), new Prisma.Decimal(0));
    const c1 = j1.lines.reduce((s, l) => s.add(l.credit), new Prisma.Decimal(0));
    expect(d1.toString()).toBe(c1.toString());

    // Retur 2 sisanya → total 2 retur = grandTotal invoice persis; invoice menjadi PAID
    const sr2 = await http()
      .post('/api/v1/sales-returns')
      .set(auth(sales))
      .send({
        salesInvoiceId: invoice.id,
        date: today,
        reason: 'Retur sisa',
        lines: [{ salesInvoiceLineId: invLineId, qty: '2', condition: 'GOOD' }],
      })
      .expect(201);
    const posted2 = await http().post(`/api/v1/sales-returns/${sr2.body.data.id}/post`).set(auth(sales)).expect(200);

    const sumGrand = new Prisma.Decimal(posted1.body.data.grandTotal).add(posted2.body.data.grandTotal);
    expect(sumGrand.toString()).toBe(invoice.grandTotal);

    const invAfter = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(invAfter.creditedAmount.toString()).toBe(invoice.grandTotal);
    expect(invAfter.paymentStatus).toBe('PAID');

    // Retur berikutnya → 422
    await http()
      .post('/api/v1/sales-returns')
      .set(auth(sales))
      .send({
        salesInvoiceId: invoice.id,
        date: today,
        reason: 'Lebih',
        lines: [{ salesInvoiceLineId: invLineId, qty: '1', condition: 'GOOD' }],
      })
      .expect(422);
  });

  it('retur DAMAGED ke gudang DAMAGED; ke gudang NORMAL → 422; invoice lunas → 422; FINANCE POST → 403', async () => {
    const { warehouse, damagedWh, product, invoice } = await makeInvoiced('2', '10000', '4000');
    const invLineId = invoice.lines[0].id as string;

    // DAMAGED ke gudang NORMAL → 422
    await http()
      .post('/api/v1/sales-returns')
      .set(auth(warehouseUser))
      .send({
        salesInvoiceId: invoice.id,
        date: today,
        reason: 'Rusak',
        lines: [{ salesInvoiceLineId: invLineId, qty: '1', condition: 'DAMAGED', warehouseId: warehouse.id }],
      })
      .expect(422);

    // DAMAGED ke gudang DAMAGED → OK
    const sr = await http()
      .post('/api/v1/sales-returns')
      .set(auth(warehouseUser))
      .send({
        salesInvoiceId: invoice.id,
        date: today,
        reason: 'Rusak di jalan',
        lines: [{ salesInvoiceLineId: invLineId, qty: '1', condition: 'DAMAGED', warehouseId: damagedWh.id }],
      })
      .expect(201);
    await http().post(`/api/v1/sales-returns/${sr.body.data.id}/post`).set(auth(warehouseUser)).expect(200);
    const balDmg = await prisma.stockBalance.findUniqueOrThrow({ where: { productId_warehouseId: { productId: product.id, warehouseId: damagedWh.id } } });
    expect(balDmg.qtyOnHand.toString()).toBe('1');

    // Simulasi invoice sudah lunas penuh (paidAmount = sisa) → retur sisa ditolak 422
    const invNow = await prisma.salesInvoice.findUniqueOrThrow({ where: { id: invoice.id } });
    await prisma.salesInvoice.update({
      where: { id: invoice.id },
      data: { paidAmount: invNow.grandTotal.sub(invNow.creditedAmount), paymentStatus: 'PAID' },
    });
    const srOver = await http()
      .post('/api/v1/sales-returns')
      .set(auth(sales))
      .send({
        salesInvoiceId: invoice.id,
        date: today,
        reason: 'Sudah lunas',
        lines: [{ salesInvoiceLineId: invLineId, qty: '1', condition: 'GOOD' }],
      })
      .expect(201);
    await http().post(`/api/v1/sales-returns/${srOver.body.data.id}/post`).set(auth(sales)).expect(422);

    // FINANCE POST /sales-returns → 403
    await http().post('/api/v1/sales-returns').set(auth(finance)).send({}).expect(403);
  });
});
