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

describe('sales invoices', () => {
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

  const makeShipped = async (items: { sellPrice: string; qty: string; discountPercent?: string }[]) => {
    const customer = await createTestCustomer(prisma, { paymentTermDays: 14 });
    const warehouse = await createTestWarehouse(prisma);
    customers.push(customer.id);
    warehouses.push(warehouse.id);

    const soLinesInput = [];
    for (const item of items) {
      const p = await createTestProduct(prisma, { sellPrice: item.sellPrice });
      products.push(p.id);
      await seedStock(engine, prisma, p.id, warehouse.id, item.qty, '1000');
      soLinesInput.push({ productId: p.id, uomId: pcsUomId, qty: item.qty, discountPercent: item.discountPercent ?? '0' });
    }
    const so = await confirmedSalesOrder(app, sales, {
      customerId: customer.id,
      warehouseId: warehouse.id,
      date: today,
      lines: soLinesInput,
    });
    const doRes = await http()
      .post('/api/v1/delivery-orders')
      .set(auth(warehouseUser))
      .send({
        salesOrderId: so.id,
        date: today,
        lines: so.lines.map((l) => ({ salesOrderLineId: l.id, qty: l.qty.toString() })),
      })
      .expect(201);
    const postedDo = await http().post(`/api/v1/delivery-orders/${doRes.body.data.id}/post`).set(auth(warehouseUser)).expect(200);
    return { customer, warehouse, so, deliveryOrder: postedDo.body.data };
  };

  it('invoice dari DO: harga & pajak dari SO, jurnal D AR + D SALES_DISCOUNT = K SALES + K PPN_OUT, SO → COMPLETED, PATCH tax-invoice', async () => {
    const { so, deliveryOrder } = await makeShipped([{ sellPrice: '10000', qty: '10', discountPercent: '10' }]);
    const doLineId = deliveryOrder.lines[0].id as string;

    // Tagih parsial 4 dulu
    const inv1 = await http()
      .post('/api/v1/sales-invoices')
      .set(auth(finance))
      .send({ salesOrderId: so.id, date: today, lines: [{ deliveryOrderLineId: doLineId, qty: '4' }] })
      .expect(201);
    expect(inv1.body.data.number).toMatch(new RegExp(`^INV-${today.slice(0, 4)}${today.slice(5, 7)}-\\d{4}$`));
    // 4*10000=40000, disc 4000, net 36000, dpp 33000, tax 3960, total 39960
    expect(inv1.body.data).toMatchObject({ subtotal: '40000', discountTotal: '4000', taxTotal: '3960', grandTotal: '39960' });

    // PATCH tax-invoice saat DRAFT → 409
    await http()
      .patch(`/api/v1/sales-invoices/${inv1.body.data.id}/tax-invoice`)
      .set(auth(finance))
      .send({ taxInvoiceNo: '0100012600000001', taxInvoiceDate: today })
      .expect(409);

    const posted1 = await http().post(`/api/v1/sales-invoices/${inv1.body.data.id}/post`).set(auth(finance)).expect(200);
    expect(posted1.body.data.status).toBe('POSTED');
    expect(posted1.body.data.outstanding).toBe('39960');

    // Jurnal: D AR 39960, D SALES_DISCOUNT 4000 / K SALES 40000, K PPN_OUT 3960
    const journal = await prisma.journalEntry.findFirstOrThrow({
      where: { source: 'SALES_INVOICE', refId: inv1.body.data.id },
      include: { lines: { include: { account: true } } },
    });
    expect(journal.lines.map((l) => [l.account.code, l.debit.toString(), l.credit.toString()]).sort()).toEqual([
      ['1-1300', '39960', '0'],
      ['2-1300', '0', '3960'],
      ['4-1000', '0', '40000'],
      ['4-3000', '4000', '0'],
    ]);

    // PATCH tax-invoice setelah POSTED: format salah → 400; format valid → 200 & diaudit
    await http()
      .patch(`/api/v1/sales-invoices/${inv1.body.data.id}/tax-invoice`)
      .set(auth(finance))
      .send({ taxInvoiceNo: 'ABC', taxInvoiceDate: today })
      .expect(400);
    const taxed = await http()
      .patch(`/api/v1/sales-invoices/${inv1.body.data.id}/tax-invoice`)
      .set(auth(finance))
      .send({ taxInvoiceNo: '0100012600000001', taxInvoiceDate: today })
      .expect(200);
    expect(taxed.body.data.taxInvoiceNo).toBe('0100012600000001');

    // Tagih melebihi sisa (minta 7 dari sisa 6) → 422
    const over = await http()
      .post('/api/v1/sales-invoices')
      .set(auth(sales))
      .send({ salesOrderId: so.id, date: today, lines: [{ deliveryOrderLineId: doLineId, qty: '7' }] })
      .expect(201);
    await http().post(`/api/v1/sales-invoices/${over.body.data.id}/post`).set(auth(sales)).expect(422);

    // Tagih sisa 6 → SO COMPLETED
    const inv2 = await http()
      .post('/api/v1/sales-invoices')
      .set(auth(sales))
      .send({ salesOrderId: so.id, date: today, lines: [{ deliveryOrderLineId: doLineId, qty: '6' }] })
      .expect(201);
    await http().post(`/api/v1/sales-invoices/${inv2.body.data.id}/post`).set(auth(sales)).expect(200);
    expect((await prisma.salesOrder.findUniqueOrThrow({ where: { id: so.id } })).status).toBe('COMPLETED');
  });

  it('diskon header 10.000 pada 3 baris pecahan PPN 11/12 → total baris = header dan jurnal seimbang; diskon > nilai → 422; WAREHOUSE → 403', async () => {
    const { so, deliveryOrder } = await makeShipped([
      { sellPrice: '3333.3333', qty: '3' },
      { sellPrice: '7777.7777', qty: '3' },
      { sellPrice: '5555.5555', qty: '3' },
    ]);

    // Diskon header melebihi total → 422
    await http()
      .post('/api/v1/sales-invoices')
      .set(auth(finance))
      .send({
        salesOrderId: so.id,
        date: today,
        headerDiscountAmount: '999999',
        lines: deliveryOrder.lines.map((l: { id: string; qty: string }) => ({ deliveryOrderLineId: l.id, qty: l.qty })),
      })
      .expect(422);

    const inv = await http()
      .post('/api/v1/sales-invoices')
      .set(auth(finance))
      .send({
        salesOrderId: so.id,
        date: today,
        headerDiscountAmount: '10000',
        lines: deliveryOrder.lines.map((l: { id: string; qty: string }) => ({ deliveryOrderLineId: l.id, qty: l.qty })),
      })
      .expect(201);

    const data = inv.body.data;
    const sumDisc = data.lines.reduce((s: Prisma.Decimal, l: { discountAmount: string }) => s.add(l.discountAmount), new Prisma.Decimal(0));
    const sumTotal = data.lines.reduce((s: Prisma.Decimal, l: { lineTotal: string }) => s.add(l.lineTotal), new Prisma.Decimal(0));
    expect(sumDisc.toString()).toBe('10000');
    expect(data.discountTotal).toBe('10000');
    expect(sumTotal.toString()).toBe(data.grandTotal);

    await http().post(`/api/v1/sales-invoices/${data.id}/post`).set(auth(finance)).expect(200);
    const journal = await prisma.journalEntry.findFirstOrThrow({
      where: { source: 'SALES_INVOICE', refId: data.id },
      include: { lines: true },
    });
    const debit = journal.lines.reduce((s, l) => s.add(l.debit), new Prisma.Decimal(0));
    const credit = journal.lines.reduce((s, l) => s.add(l.credit), new Prisma.Decimal(0));
    expect(debit.toString()).toBe(credit.toString());

    await http().post('/api/v1/sales-invoices').set(auth(warehouseUser)).send({}).expect(403);
  });
});
