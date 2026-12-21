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
import { approvedPurchaseOrder, createTestSupplier, ppnTaxRateId } from '../helpers/trade-fixtures';

describe('goods receipts', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let engine: StockEngine;
  let purchasing: Session;
  let manager: Session;
  let warehouseUser: Session;
  let sales: Session;
  let today: string;
  let ppnId: string;
  let dusUomId: string;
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
    engine = app.get(StockEngine);
    purchasing = await sessionFor(app, prisma, ['PURCHASING'], users);
    manager = await sessionFor(app, prisma, ['MANAGER'], users);
    warehouseUser = await sessionFor(app, prisma, ['WAREHOUSE'], users);
    sales = await sessionFor(app, prisma, ['SALES'], users);
    const setting = await prisma.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    today = todayIn(setting.timezone);
    ppnId = await ppnTaxRateId(prisma);
    dusUomId = (await prisma.uom.findFirstOrThrow({ where: { code: 'DUS', deletedAt: null } })).id;
    pcsUomId = (await prisma.uom.findFirstOrThrow({ where: { code: 'PCS', deletedAt: null } })).id;
  });

  afterAll(async () => {
    await softDeleteTagged(prisma, { products, warehouses, suppliers });
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  const makeFixture = async () => {
    const supplier = await createTestSupplier(prisma, { isPkp: true });
    const warehouse = await createTestWarehouse(prisma);
    const product = await createTestProduct(prisma, { altUoms: [{ code: 'DUS', factor: '24' }] });
    suppliers.push(supplier.id);
    warehouses.push(warehouse.id);
    products.push(product.id);
    return { supplier, warehouse, product };
  };

  it('terima parsial 1 dari 2 DUS: stok +24 PCS, avgCost = harga neto/PCS, PO PARTIALLY_RECEIVED, jurnal D INVENTORY / K GRNI, lalu terima sisa → RECEIVED', async () => {
    const { supplier, warehouse, product } = await makeFixture();
    // 2 DUS @ 24000, diskon 10% → net 43200 / 48 PCS = 900/PCS
    const po = await approvedPurchaseOrder(app, { purchasing, manager }, {
      supplierId: supplier.id,
      warehouseId: warehouse.id,
      date: today,
      lines: [{ productId: product.id, uomId: dusUomId, qty: '2', unitPrice: '24000', discountPercent: '10', taxRateId: ppnId }],
    });
    const poLineId = po.lines[0]!.id;

    const grn1 = await http()
      .post('/api/v1/goods-receipts')
      .set(auth(warehouseUser))
      .send({
        purchaseOrderId: po.id,
        date: today,
        supplierDeliveryNo: 'SJ-001',
        lines: [{ purchaseOrderLineId: poLineId, qty: '1' }],
      })
      .expect(201);
    expect(grn1.body.data.number).toMatch(new RegExp(`^GRN-${today.slice(0, 4)}${today.slice(5, 7)}-\\d{4}$`));
    expect(grn1.body.data.lines[0]).toMatchObject({ baseQty: '24', unitCost: '900' });

    const posted1 = await http().post(`/api/v1/goods-receipts/${grn1.body.data.id}/post`).set(auth(warehouseUser)).expect(200);
    expect(posted1.body.data.status).toBe('POSTED');

    const bal = await prisma.stockBalance.findUniqueOrThrow({ where: { productId_warehouseId: { productId: product.id, warehouseId: warehouse.id } } });
    expect(bal.qtyOnHand.toString()).toBe('24');
    const prodAfter = await prisma.product.findUniqueOrThrow({ where: { id: product.id } });
    expect(prodAfter.avgCost.toString()).toBe('900');

    const poAfter1 = await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } });
    expect(poAfter1.status).toBe('PARTIALLY_RECEIVED');

    // Cancel PO setelah ada penerimaan → 409
    await http().post(`/api/v1/purchase-orders/${po.id}/cancel`).set(auth(purchasing)).send({ reason: 'Batal' }).expect(409);

    // Jurnal D INVENTORY (1-1400) / K GRNI (2-1200) sebesar 24 * 900 = 21600
    const journal = await prisma.journalEntry.findFirstOrThrow({
      where: { source: 'GOODS_RECEIPT', refId: grn1.body.data.id },
      include: { lines: { include: { account: true } } },
    });
    const jLines = journal.lines.map((l) => [l.account.code, l.debit.toString(), l.credit.toString()]).sort();
    expect(jLines).toEqual([
      ['1-1400', '21600', '0'],
      ['2-1200', '0', '21600'],
    ]);

    // Qty melebihi sisa (coba 2 lagi padahal sisa 1) → 422, stok tetap 24
    const overGrn = await http()
      .post('/api/v1/goods-receipts')
      .set(auth(warehouseUser))
      .send({ purchaseOrderId: po.id, date: today, lines: [{ purchaseOrderLineId: poLineId, qty: '2' }] })
      .expect(201);
    await http().post(`/api/v1/goods-receipts/${overGrn.body.data.id}/post`).set(auth(warehouseUser)).expect(422);
    const balStill = await prisma.stockBalance.findUniqueOrThrow({ where: { productId_warehouseId: { productId: product.id, warehouseId: warehouse.id } } });
    expect(balStill.qtyOnHand.toString()).toBe('24');

    // GRN kedua untuk sisa 1 DUS → PO RECEIVED
    const grn2 = await http()
      .post('/api/v1/goods-receipts')
      .set(auth(warehouseUser))
      .send({ purchaseOrderId: po.id, date: today, lines: [{ purchaseOrderLineId: poLineId, qty: '1' }] })
      .expect(201);
    await http().post(`/api/v1/goods-receipts/${grn2.body.data.id}/post`).set(auth(warehouseUser)).expect(200);
    expect((await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } })).status).toBe('RECEIVED');

    // GRN ketiga pada PO RECEIVED → 409
    await http()
      .post('/api/v1/goods-receipts')
      .set(auth(warehouseUser))
      .send({ purchaseOrderId: po.id, date: today, lines: [{ purchaseOrderLineId: poLineId, qty: '1' }] })
      .expect(409);
  });

  it('avg lintas penerimaan: stok awal 10@1000, terima 10@2000 → avgCost "1500"', async () => {
    const { supplier, warehouse, product } = await makeFixture();
    await seedStock(engine, prisma, product.id, warehouse.id, '10', '1000');
    const po = await approvedPurchaseOrder(app, { purchasing, manager }, {
      supplierId: supplier.id,
      warehouseId: warehouse.id,
      date: today,
      lines: [{ productId: product.id, uomId: pcsUomId, qty: '10', unitPrice: '2000' }],
    });
    const grn = await http()
      .post('/api/v1/goods-receipts')
      .set(auth(warehouseUser))
      .send({ purchaseOrderId: po.id, date: today, lines: [{ purchaseOrderLineId: po.lines[0]!.id, qty: '10' }] })
      .expect(201);
    await http().post(`/api/v1/goods-receipts/${grn.body.data.id}/post`).set(auth(warehouseUser)).expect(200);
    expect((await prisma.product.findUniqueOrThrow({ where: { id: product.id } })).avgCost.toString()).toBe('1500');
  });

  it('GRN pada PO DRAFT → 409; baris PO milik PO lain → 422; SALES POST → 403', async () => {
    const { supplier, warehouse, product } = await makeFixture();
    const draftPo = await http()
      .post('/api/v1/purchase-orders')
      .set(auth(purchasing))
      .send({
        supplierId: supplier.id,
        warehouseId: warehouse.id,
        date: today,
        lines: [{ productId: product.id, uomId: pcsUomId, qty: '5', unitPrice: '1000' }],
      })
      .expect(201);

    await http()
      .post('/api/v1/goods-receipts')
      .set(auth(warehouseUser))
      .send({ purchaseOrderId: draftPo.body.data.id, date: today, lines: [{ purchaseOrderLineId: draftPo.body.data.lines[0].id, qty: '1' }] })
      .expect(409);

    const appPo = await approvedPurchaseOrder(app, { purchasing, manager }, {
      supplierId: supplier.id,
      warehouseId: warehouse.id,
      date: today,
      lines: [{ productId: product.id, uomId: pcsUomId, qty: '5', unitPrice: '1000' }],
    });
    await http()
      .post('/api/v1/goods-receipts')
      .set(auth(warehouseUser))
      .send({ purchaseOrderId: appPo.id, date: today, lines: [{ purchaseOrderLineId: draftPo.body.data.lines[0].id, qty: '1' }] })
      .expect(422);

    await http().post('/api/v1/goods-receipts').set(auth(sales)).send({}).expect(403);
  });
});
