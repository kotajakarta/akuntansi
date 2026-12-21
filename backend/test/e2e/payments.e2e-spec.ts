import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { todayIn } from '../../src/common/validation/date-only';
import { StockEngine } from '../../src/modules/inventory/engine/stock-engine.service';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { seedStock } from '../helpers/inventory-fixtures';
import { createTestProduct, createTestWarehouse, softDeleteTagged, testTag } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';
import { approvedPurchaseOrder, confirmedSalesOrder, createTestCustomer, createTestSupplier } from '../helpers/trade-fixtures';

describe('payments (AP & AR)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let engine: StockEngine;
  let purchasing: Session;
  let manager: Session;
  let warehouseUser: Session;
  let sales: Session;
  let finance: Session;
  let today: string;
  let pcsUomId: string;
  let kasId: string;
  let bankId: string;
  let originalIsPkp: boolean;
  const users: string[] = [];
  const products: string[] = [];
  const warehouses: string[] = [];
  const suppliers: string[] = [];
  const customers: string[] = [];
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    engine = app.get(StockEngine);
    purchasing = await sessionFor(app, prisma, ['PURCHASING'], users);
    manager = await sessionFor(app, prisma, ['MANAGER'], users);
    warehouseUser = await sessionFor(app, prisma, ['WAREHOUSE'], users);
    sales = await sessionFor(app, prisma, ['SALES'], users);
    finance = await sessionFor(app, prisma, ['FINANCE'], users);
    const setting = await prisma.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    today = todayIn(setting.timezone);
    originalIsPkp = setting.isPkp;
    await prisma.companySetting.update({ where: { id: 1 }, data: { isPkp: false } });
    pcsUomId = (await prisma.uom.findFirstOrThrow({ where: { code: 'PCS', deletedAt: null } })).id;
    kasId = (await prisma.cashBankAccount.findFirstOrThrow({ where: { code: 'KAS', deletedAt: null } })).id;
    bankId = (await prisma.cashBankAccount.findFirstOrThrow({ where: { code: 'BANK', deletedAt: null } })).id;
  });

  afterAll(async () => {
    await prisma.companySetting.update({ where: { id: 1 }, data: { isPkp: originalIsPkp } });
    await softDeleteTagged(prisma, { products, warehouses, suppliers, customers });
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  const makePostedBill = async (totalPrice = '100000') => {
    const supplier = await createTestSupplier(prisma, { isPkp: false });
    const warehouse = await createTestWarehouse(prisma);
    const product = await createTestProduct(prisma);
    suppliers.push(supplier.id);
    warehouses.push(warehouse.id);
    products.push(product.id);
    const po = await approvedPurchaseOrder(app, { purchasing, manager }, {
      supplierId: supplier.id,
      warehouseId: warehouse.id,
      date: today,
      lines: [{ productId: product.id, uomId: pcsUomId, qty: '1', unitPrice: totalPrice }],
    });
    const grn = await http()
      .post('/api/v1/goods-receipts')
      .set(auth(warehouseUser))
      .send({ purchaseOrderId: po.id, date: today, lines: [{ purchaseOrderLineId: po.lines[0]!.id, qty: '1' }] })
      .expect(201);
    const postedGrn = await http().post(`/api/v1/goods-receipts/${grn.body.data.id}/post`).set(auth(warehouseUser)).expect(200);
    const bill = await http()
      .post('/api/v1/supplier-bills')
      .set(auth(finance))
      .send({
        supplierId: supplier.id,
        date: today,
        supplierInvoiceNo: `SB-${testTag()}`,
        lines: [{ goodsReceiptLineId: postedGrn.body.data.lines[0].id, qty: '1' }],
      })
      .expect(201);
    const postedBill = await http().post(`/api/v1/supplier-bills/${bill.body.data.id}/post`).set(auth(finance)).expect(200);
    return { supplier, bill: postedBill.body.data };
  };

  const makePostedInvoice = async (customerId: string, sellPrice: string, qty = '2') => {
    const warehouse = await createTestWarehouse(prisma);
    const product = await createTestProduct(prisma, { sellPrice });
    warehouses.push(warehouse.id);
    products.push(product.id);
    await seedStock(engine, prisma, product.id, warehouse.id, qty, '1000');
    const so = await confirmedSalesOrder(app, sales, {
      customerId,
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
    const inv = await http()
      .post('/api/v1/sales-invoices')
      .set(auth(finance))
      .send({ salesOrderId: so.id, date: today, lines: [{ deliveryOrderLineId: postedDo.body.data.lines[0].id, qty }] })
      .expect(201);
    return (await http().post(`/api/v1/sales-invoices/${inv.body.data.id}/post`).set(auth(finance)).expect(200)).body.data;
  };

  it('bayar supplier cicilan 40% lalu 60%: status PARTIAL lalu PAID, jurnal D AP / K Bank, detail bill memuat allocations & outstanding', async () => {
    const { supplier, bill } = await makePostedBill('100000');

    // Cicilan 40% (40000)
    const pay1 = await http()
      .post('/api/v1/payments')
      .set(auth(finance))
      .send({
        direction: 'OUT',
        date: today,
        cashBankAccountId: bankId,
        supplierId: supplier.id,
        amount: '40000',
        allocations: [{ supplierBillId: bill.id, amount: '40000' }],
      })
      .expect(201);
    expect(pay1.body.data.number).toMatch(new RegExp(`^PAY-${today.slice(0, 4)}${today.slice(5, 7)}-\\d{4}$`));
    await http().post(`/api/v1/payments/${pay1.body.data.id}/post`).set(auth(finance)).expect(200);

    // PATCH setelah post → 409
    await http().patch(`/api/v1/payments/${pay1.body.data.id}`).set(auth(finance)).send({ notes: 'Edit' }).expect(409);

    const billMid = await http().get(`/api/v1/supplier-bills/${bill.id}`).set(auth(finance)).expect(200);
    expect(billMid.body.data.paymentStatus).toBe('PARTIAL');
    expect(billMid.body.data.outstanding).toBe('60000');
    expect(billMid.body.data.allocations).toHaveLength(1);

    const j1 = await prisma.journalEntry.findFirstOrThrow({
      where: { source: 'PAYMENT', refId: pay1.body.data.id },
      include: { lines: { include: { account: true } } },
    });
    expect(j1.lines.map((l) => [l.account.code, l.debit.toString(), l.credit.toString()]).sort()).toEqual([
      ['1-1200', '0', '40000'],
      ['2-1100', '40000', '0'],
    ]);

    // Alokasi melebihi sisa (60001) → 422
    const over = await http()
      .post('/api/v1/payments')
      .set(auth(finance))
      .send({
        direction: 'OUT',
        date: today,
        cashBankAccountId: bankId,
        supplierId: supplier.id,
        amount: '60001',
        allocations: [{ supplierBillId: bill.id, amount: '60001' }],
      })
      .expect(201);
    await http().post(`/api/v1/payments/${over.body.data.id}/post`).set(auth(finance)).expect(422);

    // Pelunasan sisa 60% (60000) → PAID
    const pay2 = await http()
      .post('/api/v1/payments')
      .set(auth(finance))
      .send({
        direction: 'OUT',
        date: today,
        cashBankAccountId: bankId,
        supplierId: supplier.id,
        amount: '60000',
        allocations: [{ supplierBillId: bill.id, amount: '60000' }],
      })
      .expect(201);
    await http().post(`/api/v1/payments/${pay2.body.data.id}/post`).set(auth(finance)).expect(200);

    const billDone = await http().get(`/api/v1/supplier-bills/${bill.id}`).set(auth(finance)).expect(200);
    expect(billDone.body.data.paymentStatus).toBe('PAID');
    expect(billDone.body.data.outstanding).toBe('0');
    expect(billDone.body.data.allocations).toHaveLength(2);
  });

  it('terima pembayaran customer untuk 2 invoice sekaligus (salah satu ada retur): jurnal D Kas / K AR, validasi gagal → 422, PURCHASING → 403', async () => {
    const customer = await createTestCustomer(prisma);
    const otherCust = await createTestCustomer(prisma);
    customers.push(customer.id, otherCust.id);

    // Inv1: 2 * 10000 = 20000; retur 1 (10000) → sisa piutang 10000
    const inv1 = await makePostedInvoice(customer.id, '10000', '2');
    const sr = await http()
      .post('/api/v1/sales-returns')
      .set(auth(sales))
      .send({
        salesInvoiceId: inv1.id,
        date: today,
        reason: 'Retur 1',
        lines: [{ salesInvoiceLineId: inv1.lines[0].id, qty: '1', condition: 'GOOD' }],
      })
      .expect(201);
    await http().post(`/api/v1/sales-returns/${sr.body.data.id}/post`).set(auth(sales)).expect(200);

    // Inv2: 2 * 15000 = 30000
    const inv2 = await makePostedInvoice(customer.id, '15000', '2');

    // Total alokasi != amount → 422
    await http()
      .post('/api/v1/payments')
      .set(auth(finance))
      .send({
        direction: 'IN',
        date: today,
        cashBankAccountId: kasId,
        customerId: customer.id,
        amount: '25000',
        allocations: [{ salesInvoiceId: inv2.id, amount: '20000' }],
      })
      .expect(422);

    // Arah OUT dengan salesInvoiceId → 422
    const supplier = await createTestSupplier(prisma, { isPkp: false });
    suppliers.push(supplier.id);
    await http()
      .post('/api/v1/payments')
      .set(auth(finance))
      .send({
        direction: 'OUT',
        date: today,
        cashBankAccountId: kasId,
        supplierId: supplier.id,
        amount: '10000',
        allocations: [{ salesInvoiceId: inv2.id, amount: '10000' }],
      })
      .expect(422);

    // Invoice milik customer lain → 422 saat post
    const wrongCust = await http()
      .post('/api/v1/payments')
      .set(auth(finance))
      .send({
        direction: 'IN',
        date: today,
        cashBankAccountId: kasId,
        customerId: otherCust.id,
        amount: '10000',
        allocations: [{ salesInvoiceId: inv2.id, amount: '10000' }],
      })
      .expect(201);
    await http().post(`/api/v1/payments/${wrongCust.body.data.id}/post`).set(auth(finance)).expect(422);

    // Bayar inv1 10000 (sisa setelah retur) + inv2 20000 (sebagian) = 30000
    const rcv = await http()
      .post('/api/v1/payments')
      .set(auth(finance))
      .send({
        direction: 'IN',
        date: today,
        cashBankAccountId: kasId,
        customerId: customer.id,
        amount: '30000',
        allocations: [
          { salesInvoiceId: inv1.id, amount: '10000' },
          { salesInvoiceId: inv2.id, amount: '20000' },
        ],
      })
      .expect(201);
    expect(rcv.body.data.number).toMatch(new RegExp(`^RCV-${today.slice(0, 4)}${today.slice(5, 7)}-\\d{4}$`));
    await http().post(`/api/v1/payments/${rcv.body.data.id}/post`).set(auth(finance)).expect(200);

    const inv1Detail = await http().get(`/api/v1/sales-invoices/${inv1.id}`).set(auth(finance)).expect(200);
    expect(inv1Detail.body.data.paymentStatus).toBe('PAID');
    expect(inv1Detail.body.data.outstanding).toBe('0');
    expect(inv1Detail.body.data.allocations).toHaveLength(1);

    const inv2Detail = await http().get(`/api/v1/sales-invoices/${inv2.id}`).set(auth(finance)).expect(200);
    expect(inv2Detail.body.data.paymentStatus).toBe('PARTIAL');
    expect(inv2Detail.body.data.outstanding).toBe('10000');

    const jRcv = await prisma.journalEntry.findFirstOrThrow({
      where: { source: 'PAYMENT', refId: rcv.body.data.id },
      include: { lines: { include: { account: true } } },
    });
    expect(jRcv.lines.map((l) => [l.account.code, l.debit.toString(), l.credit.toString()]).sort()).toEqual([
      ['1-1100', '30000', '0'],
      ['1-1300', '0', '30000'],
    ]);

    await http().post('/api/v1/payments').set(auth(purchasing)).send({}).expect(403);
  });
});
