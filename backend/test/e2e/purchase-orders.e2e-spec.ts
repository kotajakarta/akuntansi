import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { Prisma } from '../../src/generated/prisma/client';
import { todayIn } from '../../src/common/validation/date-only';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { createTestProduct, createTestWarehouse, softDeleteTagged } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';
import { createTestSupplier, ppnTaxRateId } from '../helpers/trade-fixtures';

describe('purchase orders', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let purchasing: Session;
  let manager: Session;
  let warehouseUser: Session;
  let sales: Session;
  let today: string;
  let ppnId: string;
  let dusUomId: string;
  let pcsUomId: string;
  let originalThreshold: Prisma.Decimal;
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
    sales = await sessionFor(app, prisma, ['SALES'], users);
    const setting = await prisma.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    today = todayIn(setting.timezone);
    originalThreshold = setting.poApprovalThreshold;
    ppnId = await ppnTaxRateId(prisma);
    dusUomId = (await prisma.uom.findFirstOrThrow({ where: { code: 'DUS', deletedAt: null } })).id;
    pcsUomId = (await prisma.uom.findFirstOrThrow({ where: { code: 'PCS', deletedAt: null } })).id;
  });

  afterAll(async () => {
    await prisma.companySetting.update({ where: { id: 1 }, data: { poApprovalThreshold: originalThreshold } });
    await softDeleteTagged(prisma, { products, warehouses, suppliers });
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  const makeFixture = async (isPkp = true) => {
    const supplier = await createTestSupplier(prisma, { isPkp, paymentTermDays: 30 });
    const warehouse = await createTestWarehouse(prisma);
    const p1 = await createTestProduct(prisma, { altUoms: [{ code: 'DUS', factor: '24' }] });
    const p2 = await createTestProduct(prisma);
    suppliers.push(supplier.id);
    warehouses.push(warehouse.id);
    products.push(p1.id, p2.id);
    return { supplier, warehouse, p1, p2 };
  };

  it('PURCHASING membuat PO 2 baris (DUS faktor 24, PPN 12% 11/12, diskon 10%): nomor PO, baseQty, total sesuai', async () => {
    const { supplier, warehouse, p1, p2 } = await makeFixture(true);
    const res = await http()
      .post('/api/v1/purchase-orders')
      .set(auth(purchasing))
      .send({
        supplierId: supplier.id,
        warehouseId: warehouse.id,
        date: today,
        lines: [
          { productId: p1.id, uomId: dusUomId, qty: '2', unitPrice: '50000', discountPercent: '10', taxRateId: ppnId },
          { productId: p2.id, uomId: pcsUomId, qty: '5', unitPrice: '10000', discountPercent: '0', taxRateId: ppnId },
        ],
      })
      .expect(201);

    const po = res.body.data;
    expect(po.number).toMatch(new RegExp(`^PO-${today.slice(0, 4)}${today.slice(5, 7)}-\\d{4}$`));
    expect(po.status).toBe('DRAFT');
    expect(po.paymentTermDays).toBe(30);
    // Baris 1: 2*50000=100000, disc 10000, net 90000, dpp 82500, tax 9900, total 99900, baseQty 48
    // Baris 2: 5*10000=50000, disc 0, net 50000, dpp 45833.33, tax 5500, total 55500, baseQty 5
    expect(po.lines[0]).toMatchObject({ baseQty: '48', conversionFactor: '24', lineSubtotal: '100000', discountAmount: '10000', taxAmount: '9900', lineTotal: '99900' });
    expect(po.subtotal).toBe('150000');
    expect(po.discountTotal).toBe('10000');
    expect(po.taxTotal).toBe('15400');
    expect(po.grandTotal).toBe('155400');

    const audit = await prisma.auditLog.count({ where: { entityType: 'PurchaseOrder', entityId: po.id, action: 'CREATE' } });
    expect(audit).toBe(1);
  });

  it('SALES POST /purchase-orders → 403; WAREHOUSE GET → 200', async () => {
    await http().post('/api/v1/purchase-orders').set(auth(sales)).send({}).expect(403);
    await http().get('/api/v1/purchase-orders').set(auth(warehouseUser)).expect(200);
  });

  it('PPN pada supplier non-PKP → 422; satuan bukan milik produk → 422; baris duplikat → 422', async () => {
    const { supplier, warehouse, p1, p2 } = await makeFixture(false);
    await http()
      .post('/api/v1/purchase-orders')
      .set(auth(purchasing))
      .send({
        supplierId: supplier.id,
        warehouseId: warehouse.id,
        date: today,
        lines: [{ productId: p1.id, uomId: pcsUomId, qty: '1', unitPrice: '1000', taxRateId: ppnId }],
      })
      .expect(422);

    await http()
      .post('/api/v1/purchase-orders')
      .set(auth(purchasing))
      .send({
        supplierId: supplier.id,
        warehouseId: warehouse.id,
        date: today,
        lines: [{ productId: p2.id, uomId: dusUomId, qty: '1', unitPrice: '1000' }],
      })
      .expect(422);

    await http()
      .post('/api/v1/purchase-orders')
      .set(auth(purchasing))
      .send({
        supplierId: supplier.id,
        warehouseId: warehouse.id,
        date: today,
        lines: [
          { productId: p1.id, uomId: pcsUomId, qty: '1', unitPrice: '1000' },
          { productId: p1.id, uomId: pcsUomId, qty: '2', unitPrice: '1000' },
        ],
      })
      .expect(422);
  });

  it('PATCH lines menghitung ulang total; PATCH setelah submit → 409', async () => {
    const { supplier, warehouse, p1 } = await makeFixture(false);
    await prisma.companySetting.update({ where: { id: 1 }, data: { poApprovalThreshold: new Prisma.Decimal('0') } });
    const created = await http()
      .post('/api/v1/purchase-orders')
      .set(auth(purchasing))
      .send({
        supplierId: supplier.id,
        warehouseId: warehouse.id,
        date: today,
        lines: [{ productId: p1.id, uomId: pcsUomId, qty: '2', unitPrice: '5000' }],
      })
      .expect(201);
    const id = created.body.data.id as string;

    const updated = await http()
      .patch(`/api/v1/purchase-orders/${id}`)
      .set(auth(purchasing))
      .send({ lines: [{ productId: p1.id, uomId: pcsUomId, qty: '4', unitPrice: '5000' }] })
      .expect(200);
    expect(updated.body.data.grandTotal).toBe('20000');

    await http().post(`/api/v1/purchase-orders/${id}/submit`).set(auth(purchasing)).expect(200);
    await http()
      .patch(`/api/v1/purchase-orders/${id}`)
      .set(auth(purchasing))
      .send({ notes: 'Terlambat' })
      .expect(409);
  });

  it('threshold 0: submit → SUBMITTED; approve oleh pembuat → 403; MANAGER lain approve → APPROVED; reject & cancel', async () => {
    const { supplier, warehouse, p1 } = await makeFixture(false);
    await prisma.companySetting.update({ where: { id: 1 }, data: { poApprovalThreshold: new Prisma.Decimal('0') } });

    // PO dibuat oleh MANAGER sendiri → tidak boleh approve sendiri
    const selfRes = await http()
      .post('/api/v1/purchase-orders')
      .set(auth(manager))
      .send({
        supplierId: supplier.id,
        warehouseId: warehouse.id,
        date: today,
        lines: [{ productId: p1.id, uomId: pcsUomId, qty: '1', unitPrice: '10000' }],
      })
      .expect(201);
    const selfId = selfRes.body.data.id as string;
    await http().post(`/api/v1/purchase-orders/${selfId}/submit`).set(auth(manager)).expect(200);
    await http().post(`/api/v1/purchase-orders/${selfId}/approve`).set(auth(manager)).expect(403);

    // PO dibuat oleh PURCHASING → submit → reject → DRAFT → submit → MANAGER approve → cancel
    const poRes = await http()
      .post('/api/v1/purchase-orders')
      .set(auth(purchasing))
      .send({
        supplierId: supplier.id,
        warehouseId: warehouse.id,
        date: today,
        lines: [{ productId: p1.id, uomId: pcsUomId, qty: '2', unitPrice: '10000' }],
      })
      .expect(201);
    const poId = poRes.body.data.id as string;
    const sub = await http().post(`/api/v1/purchase-orders/${poId}/submit`).set(auth(purchasing)).expect(200);
    expect(sub.body.data.status).toBe('SUBMITTED');

    const rej = await http()
      .post(`/api/v1/purchase-orders/${poId}/reject`)
      .set(auth(manager))
      .send({ reason: 'Revisi harga' })
      .expect(200);
    expect(rej.body.data.status).toBe('DRAFT');

    await http().post(`/api/v1/purchase-orders/${poId}/submit`).set(auth(purchasing)).expect(200);
    const appRes = await http().post(`/api/v1/purchase-orders/${poId}/approve`).set(auth(manager)).expect(200);
    expect(appRes.body.data.status).toBe('APPROVED');

    const canRes = await http()
      .post(`/api/v1/purchase-orders/${poId}/cancel`)
      .set(auth(purchasing))
      .send({ reason: 'Supplier kehabisan stok' })
      .expect(200);
    expect(canRes.body.data.status).toBe('CANCELLED');
    expect(canRes.body.data.cancelReason).toBe('Supplier kehabisan stok');

    const audits = await prisma.auditLog.findMany({ where: { entityType: 'PurchaseOrder', entityId: poId } });
    expect(audits.map((a) => a.action)).toEqual(expect.arrayContaining(['CREATE', 'REJECT', 'APPROVE', 'CANCEL']));
  });

  it('threshold di atas grandTotal: submit langsung APPROVED', async () => {
    const { supplier, warehouse, p1 } = await makeFixture(false);
    await prisma.companySetting.update({ where: { id: 1 }, data: { poApprovalThreshold: new Prisma.Decimal('100000') } });
    const created = await http()
      .post('/api/v1/purchase-orders')
      .set(auth(purchasing))
      .send({
        supplierId: supplier.id,
        warehouseId: warehouse.id,
        date: today,
        lines: [{ productId: p1.id, uomId: pcsUomId, qty: '5', unitPrice: '10000' }],
      })
      .expect(201);
    const sub = await http().post(`/api/v1/purchase-orders/${created.body.data.id}/submit`).set(auth(purchasing)).expect(200);
    expect(sub.body.data.status).toBe('APPROVED');
    expect(sub.body.data.approvedById).toBeNull();
    await prisma.companySetting.update({ where: { id: 1 }, data: { poApprovalThreshold: new Prisma.Decimal('0') } });
  });
});
