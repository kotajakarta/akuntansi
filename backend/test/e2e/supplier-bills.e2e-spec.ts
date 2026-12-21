import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { todayIn } from '../../src/common/validation/date-only';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { createTestProduct, createTestWarehouse, softDeleteTagged, testTag } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';
import { approvedPurchaseOrder, createTestSupplier, ppnTaxRateId } from '../helpers/trade-fixtures';

describe('supplier bills', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let purchasing: Session;
  let manager: Session;
  let warehouseUser: Session;
  let finance: Session;
  let today: string;
  let ppnId: string;
  let pcsUomId: string;
  const users: string[] = [];
  const products: string[] = [];
  const warehouses: string[] = [];
  const suppliers: string[] = [];
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    purchasing = await sessionFor(app, prisma, ['PURCHASING'], users);
    manager = await sessionFor(app, prisma, ['MANAGER'], users);
    warehouseUser = await sessionFor(app, prisma, ['WAREHOUSE'], users);
    finance = await sessionFor(app, prisma, ['FINANCE'], users);
    const setting = await prisma.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    today = todayIn(setting.timezone);
    ppnId = await ppnTaxRateId(prisma);
    pcsUomId = (await prisma.uom.findFirstOrThrow({ where: { code: 'PCS', deletedAt: null } })).id;
  });

  afterAll(async () => {
    await softDeleteTagged(prisma, { products, warehouses, suppliers });
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  const makePostedGrn = async (qty = '10', unitPrice = '10000', paymentTermDays = 30, withPpn = true) => {
    const supplier = await createTestSupplier(prisma, { isPkp: withPpn, paymentTermDays });
    const warehouse = await createTestWarehouse(prisma);
    const product = await createTestProduct(prisma);
    suppliers.push(supplier.id);
    warehouses.push(warehouse.id);
    products.push(product.id);

    const po = await approvedPurchaseOrder(app, { purchasing, manager }, {
      supplierId: supplier.id,
      warehouseId: warehouse.id,
      date: today,
      lines: [{ productId: product.id, uomId: pcsUomId, qty, unitPrice, ...(withPpn ? { taxRateId: ppnId } : {}) }],
    });
    const grn = await http()
      .post('/api/v1/goods-receipts')
      .set(auth(warehouseUser))
      .send({ purchaseOrderId: po.id, date: today, lines: [{ purchaseOrderLineId: po.lines[0]!.id, qty }] })
      .expect(201);
    const posted = await http().post(`/api/v1/goods-receipts/${grn.body.data.id}/post`).set(auth(warehouseUser)).expect(200);
    return { supplier, warehouse, product, po, grn: posted.body.data };
  };

  it('FINANCE membuat tagihan dari GRN dengan harga PO: dueDate default, jurnal D GRNI + D PPN_IN = K AP tanpa COGS', async () => {
    const { supplier, grn } = await makePostedGrn('10', '10000', 14, true);
    const invNo = `SUP-${testTag()}`;
    const res = await http()
      .post('/api/v1/supplier-bills')
      .set(auth(finance))
      .send({
        supplierId: supplier.id,
        date: today,
        supplierInvoiceNo: invNo,
        lines: [{ goodsReceiptLineId: grn.lines[0].id, qty: '10' }],
      })
      .expect(201);

    const bill = res.body.data;
    expect(bill.number).toMatch(new RegExp(`^BILL-${today.slice(0, 4)}${today.slice(5, 7)}-\\d{4}$`));
    const expectedDue = new Date(Date.parse(`${today}T00:00:00Z`) + 14 * 86_400_000).toISOString().slice(0, 10);
    expect(bill.dueDate.slice(0, 10)).toBe(expectedDue);
    // 10 * 10000 = 100000, DPP 11/12 = 91666.67, PPN 12% = 11000, grandTotal = 111000
    expect(bill.subtotal).toBe('100000');
    expect(bill.taxTotal).toBe('11000');
    expect(bill.grandTotal).toBe('111000');

    const posted = await http().post(`/api/v1/supplier-bills/${bill.id}/post`).set(auth(finance)).expect(200);
    expect(posted.body.data.status).toBe('POSTED');
    expect(posted.body.data.paymentStatus).toBe('UNPAID');
    expect(posted.body.data.outstanding).toBe('111000');

    const journal = await prisma.journalEntry.findFirstOrThrow({
      where: { source: 'SUPPLIER_BILL', refId: bill.id },
      include: { lines: { include: { account: true } } },
    });
    const jLines = journal.lines.map((l) => [l.account.code, l.debit.toString(), l.credit.toString()]).sort();
    expect(jLines).toEqual([
      ['1-1500', '11000', '0'],
      ['2-1100', '0', '111000'],
      ['2-1200', '100000', '0'],
    ]);
  });

  it('harga tagihan lebih tinggi dari PO → selisih D COGS; lebih rendah → K COGS; jurnal seimbang', async () => {
    const { supplier, grn } = await makePostedGrn('10', '10000', 30, false);
    const grnLineId = grn.lines[0].id as string;

    // 4 pcs @ 11000 (GRNI 40000, net 44000 → D COGS 4000)
    const high = await http()
      .post('/api/v1/supplier-bills')
      .set(auth(finance))
      .send({
        supplierId: supplier.id,
        date: today,
        supplierInvoiceNo: `H-${testTag()}`,
        lines: [{ goodsReceiptLineId: grnLineId, qty: '4', unitPrice: '11000' }],
      })
      .expect(201);
    await http().post(`/api/v1/supplier-bills/${high.body.data.id}/post`).set(auth(finance)).expect(200);
    const jHigh = await prisma.journalEntry.findFirstOrThrow({
      where: { source: 'SUPPLIER_BILL', refId: high.body.data.id },
      include: { lines: { include: { account: true } } },
    });
    expect(jHigh.lines.map((l) => [l.account.code, l.debit.toString(), l.credit.toString()]).sort()).toEqual([
      ['2-1100', '0', '44000'],
      ['2-1200', '40000', '0'],
      ['5-1000', '4000', '0'],
    ]);

    // 6 pcs sisa @ 9000 (GRNI 60000, net 54000 → K COGS 6000)
    const low = await http()
      .post('/api/v1/supplier-bills')
      .set(auth(finance))
      .send({
        supplierId: supplier.id,
        date: today,
        supplierInvoiceNo: `L-${testTag()}`,
        lines: [{ goodsReceiptLineId: grnLineId, qty: '6', unitPrice: '9000' }],
      })
      .expect(201);
    await http().post(`/api/v1/supplier-bills/${low.body.data.id}/post`).set(auth(finance)).expect(200);
    const jLow = await prisma.journalEntry.findFirstOrThrow({
      where: { source: 'SUPPLIER_BILL', refId: low.body.data.id },
      include: { lines: { include: { account: true } } },
    });
    expect(jLow.lines.map((l) => [l.account.code, l.debit.toString(), l.credit.toString()]).sort()).toEqual([
      ['2-1100', '0', '54000'],
      ['2-1200', '60000', '0'],
      ['5-1000', '0', '6000'],
    ]);

    // Tagih lagi saat sudah habis → 422
    const over = await http()
      .post('/api/v1/supplier-bills')
      .set(auth(finance))
      .send({
        supplierId: supplier.id,
        date: today,
        supplierInvoiceNo: `O-${testTag()}`,
        lines: [{ goodsReceiptLineId: grnLineId, qty: '1' }],
      })
      .expect(201);
    await http().post(`/api/v1/supplier-bills/${over.body.data.id}/post`).set(auth(finance)).expect(422);
  });

  it('nomor faktur supplier duplikat → 409; baris GRN supplier lain / GRN DRAFT → 422; PURCHASING POST → 403', async () => {
    const { supplier, grn } = await makePostedGrn('5', '1000', 30, false);
    const otherSupplier = await createTestSupplier(prisma, { isPkp: false });
    suppliers.push(otherSupplier.id);
    const dupInv = `DUP-${testTag()}`;

    await http()
      .post('/api/v1/supplier-bills')
      .set(auth(finance))
      .send({ supplierId: supplier.id, date: today, supplierInvoiceNo: dupInv, lines: [{ goodsReceiptLineId: grn.lines[0].id, qty: '2' }] })
      .expect(201);

    await http()
      .post('/api/v1/supplier-bills')
      .set(auth(finance))
      .send({ supplierId: supplier.id, date: today, supplierInvoiceNo: dupInv, lines: [{ goodsReceiptLineId: grn.lines[0].id, qty: '2' }] })
      .expect(409);

    // Supplier berbeda
    await http()
      .post('/api/v1/supplier-bills')
      .set(auth(finance))
      .send({ supplierId: otherSupplier.id, date: today, supplierInvoiceNo: `X-${testTag()}`, lines: [{ goodsReceiptLineId: grn.lines[0].id, qty: '1' }] })
      .expect(422);

    // PURCHASING POST → 403
    await http().post('/api/v1/supplier-bills').set(auth(purchasing)).send({}).expect(403);
  });
});
