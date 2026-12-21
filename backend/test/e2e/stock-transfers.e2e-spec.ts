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

describe('transfer antar gudang', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let engine: StockEngine;
  let warehouseUser: Session;
  let sales: Session;
  let today: string;
  const users: string[] = [];
  const products: string[] = [];
  const warehouses: string[] = [];
  const uomIds: Record<string, string> = {};
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const http = () => request(app.getHttpServer());

  const fixture = async (qtyPcs: string) => {
    const p = await createTestProduct(prisma, { altUoms: [{ code: 'DUS', factor: '24' }] });
    const a = await createTestWarehouse(prisma);
    const b = await createTestWarehouse(prisma);
    products.push(p.id);
    warehouses.push(a.id, b.id);
    await seedStock(engine, prisma, p.id, a.id, qtyPcs, '1000');
    return { p, a, b };
  };
  const createTrf = (body: Record<string, unknown>, who: Session = warehouseUser) =>
    http().post('/api/v1/stock-transfers').set(auth(who)).send({ date: today, ...body });
  const action = (id: string, name: string) => http().post(`/api/v1/stock-transfers/${id}/${name}`).set(auth(warehouseUser)).send({});
  const onHand = async (productId: string, warehouseId: string): Promise<string> => {
    const b = await prisma.stockBalance.findUnique({ where: { productId_warehouseId: { productId, warehouseId } } });
    return b?.qtyOnHand.toString() ?? '0';
  };

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    engine = app.get(StockEngine);
    warehouseUser = await sessionFor(app, prisma, ['WAREHOUSE'], users);
    sales = await sessionFor(app, prisma, ['SALES'], users);
    const setting = await prisma.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    today = todayIn(setting.timezone);
    for (const u of await prisma.uom.findMany({ where: { code: { in: ['PCS', 'DUS', 'KG'] }, deletedAt: null } })) {
      uomIds[u.code] = u.id;
    }
  });

  afterAll(async () => {
    await softDeleteTagged(prisma, { products, warehouses });
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  it('transfer 2 DUS (faktor 24) dari A ke B: ship → A −48, receive → B +48; avgCost tetap; tanpa jurnal', async () => {
    const { p, a, b } = await fixture('100');
    const trf = (
      await createTrf({ fromWarehouseId: a.id, toWarehouseId: b.id, lines: [{ productId: p.id, uomId: uomIds.DUS, qty: '2' }] }).expect(201)
    ).body.data;
    expect(trf.number).toMatch(/^TRF-\d{6}-\d{4}$/);
    expect(trf.status).toBe('DRAFT');
    expect(trf.lines[0]).toMatchObject({ qty: '2', conversionFactor: '24', baseQty: '48' });
    expect(trf.fromWarehouse.code).toBe(a.code);

    const shipped = await action(trf.id, 'ship').expect(200);
    expect(shipped.body.data.status).toBe('IN_TRANSIT');
    expect(shipped.body.data.shippedAt).not.toBeNull();
    expect(await onHand(p.id, a.id)).toBe('52');
    expect(await onHand(p.id, b.id)).toBe('0');

    const received = await action(trf.id, 'receive').expect(200);
    expect(received.body.data.status).toBe('RECEIVED');
    expect(await onHand(p.id, b.id)).toBe('48');
    const product = await prisma.product.findUniqueOrThrow({ where: { id: p.id } });
    expect(product.avgCost.toString()).toBe('1000');
    const moves = await prisma.stockMovement.findMany({ where: { refId: trf.id }, orderBy: { createdAt: 'asc' } });
    expect(moves.map((m) => [m.type, m.warehouseId, m.qtyChange.toString(), m.refNumber])).toEqual([
      ['TRANSFER_OUT', a.id, '-48', trf.number],
      ['TRANSFER_IN', b.id, '48', trf.number],
    ]);
    expect(await prisma.journalEntry.count({ where: { refId: trf.id } })).toBe(0);
  });

  it('ship melebihi available → 422 "Stok tidak cukup", status tetap DRAFT', async () => {
    const { p, a, b } = await fixture('10');
    const trf = (
      await createTrf({ fromWarehouseId: a.id, toWarehouseId: b.id, lines: [{ productId: p.id, uomId: uomIds.DUS, qty: '1' }] }).expect(201)
    ).body.data;
    const res = await action(trf.id, 'ship').expect(422);
    expect(res.body.message).toBe('Stok tidak cukup');
    expect(res.body.errors[0].field).toBe(p.sku);
    const detail = await http().get(`/api/v1/stock-transfers/${trf.id}`).set(auth(warehouseUser)).expect(200);
    expect(detail.body.data.status).toBe('DRAFT');
    expect(await onHand(p.id, a.id)).toBe('10');
  });

  it('asal = tujuan → 422; satuan bukan milik produk → 422; baris duplikat → 422; tanggal besok → 422', async () => {
    const { p, a, b } = await fixture('10');
    await createTrf({ fromWarehouseId: a.id, toWarehouseId: a.id, lines: [{ productId: p.id, uomId: uomIds.PCS, qty: '1' }] }).expect(422);
    await createTrf({ fromWarehouseId: a.id, toWarehouseId: b.id, lines: [{ productId: p.id, uomId: uomIds.KG, qty: '1' }] }).expect(422);
    await createTrf({
      fromWarehouseId: a.id,
      toWarehouseId: b.id,
      lines: [
        { productId: p.id, uomId: uomIds.PCS, qty: '1' },
        { productId: p.id, uomId: uomIds.PCS, qty: '2' },
      ],
    }).expect(422);
    const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    await createTrf({ date: tomorrow, fromWarehouseId: a.id, toWarehouseId: b.id, lines: [{ productId: p.id, uomId: uomIds.PCS, qty: '1' }] }).expect(422);
    await createTrf({ fromWarehouseId: a.id, toWarehouseId: b.id, lines: [{ productId: p.id, uomId: uomIds.PCS, qty: '0' }] }).expect(400);
  });

  it('cancel saat IN_TRANSIT mengembalikan stok ke A (movement TRANSFER_IN di A); cancel DRAFT tanpa movement', async () => {
    const { p, a, b } = await fixture('30');
    const trf = (
      await createTrf({ fromWarehouseId: a.id, toWarehouseId: b.id, lines: [{ productId: p.id, uomId: uomIds.PCS, qty: '12' }] }).expect(201)
    ).body.data;
    await action(trf.id, 'ship').expect(200);
    expect(await onHand(p.id, a.id)).toBe('18');
    const cancelled = await action(trf.id, 'cancel').expect(200);
    expect(cancelled.body.data.status).toBe('CANCELLED');
    expect(await onHand(p.id, a.id)).toBe('30');
    expect(await onHand(p.id, b.id)).toBe('0');
    const back = await prisma.stockMovement.findFirstOrThrow({ where: { refId: trf.id, type: 'TRANSFER_IN' } });
    expect(back.warehouseId).toBe(a.id);
    await action(trf.id, 'receive').expect(409);

    const draft = (
      await createTrf({ fromWarehouseId: a.id, toWarehouseId: b.id, lines: [{ productId: p.id, uomId: uomIds.PCS, qty: '1' }] }).expect(201)
    ).body.data;
    await action(draft.id, 'cancel').expect(200);
    expect(await prisma.stockMovement.count({ where: { refId: draft.id } })).toBe(0);
  });

  it('receive dua kali → 409; receive DRAFT → 409; PATCH setelah ship → 409', async () => {
    const { p, a, b } = await fixture('5');
    const trf = (
      await createTrf({ fromWarehouseId: a.id, toWarehouseId: b.id, lines: [{ productId: p.id, uomId: uomIds.PCS, qty: '5' }] }).expect(201)
    ).body.data;
    await action(trf.id, 'receive').expect(409);
    const patched = await http()
      .patch(`/api/v1/stock-transfers/${trf.id}`)
      .set(auth(warehouseUser))
      .send({ notes: 'Kirim pagi', lines: [{ productId: p.id, uomId: uomIds.PCS, qty: '4' }] })
      .expect(200);
    expect(patched.body.data.lines[0].baseQty).toBe('4');
    await action(trf.id, 'ship').expect(200);
    await http().patch(`/api/v1/stock-transfers/${trf.id}`).set(auth(warehouseUser)).send({ notes: 'x' }).expect(409);
    await action(trf.id, 'receive').expect(200);
    await action(trf.id, 'receive').expect(409);
    expect(await onHand(p.id, b.id)).toBe('4');
  });

  it('SALES POST /stock-transfers → 403, GET → 200', async () => {
    await createTrf({ fromWarehouseId: '00000000-0000-4000-8000-000000000001', toWarehouseId: '00000000-0000-4000-8000-000000000002', lines: [] }, sales).expect(403);
    await http().get('/api/v1/stock-transfers').set(auth(sales)).expect(200);
  });
});
