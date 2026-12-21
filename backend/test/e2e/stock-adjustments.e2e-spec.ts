import { randomUUID } from 'node:crypto';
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

// Catatan: approve membuat jurnal sungguhan di periode berjalan (residu dev, spec §5).
describe('stock opname / adjustment', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let engine: StockEngine;
  let warehouseUser: Session;
  let manager: Session;
  let today: string;
  const users: string[] = [];
  const products: string[] = [];
  const warehouses: string[] = [];
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const http = () => request(app.getHttpServer());

  const fixture = async (qty: string, cost: string) => {
    const p = await createTestProduct(prisma);
    const w = await createTestWarehouse(prisma);
    products.push(p.id);
    warehouses.push(w.id);
    if (qty !== '0') await seedStock(engine, prisma, p.id, w.id, qty, cost);
    return { p, w };
  };
  const createAdj = (body: Record<string, unknown>, who: Session = warehouseUser) =>
    http().post('/api/v1/stock-adjustments').set(auth(who)).send({ date: today, reason: 'Opname bulanan', ...body });
  const action = (id: string, name: string, who: Session, body: Record<string, unknown> = {}) =>
    http().post(`/api/v1/stock-adjustments/${id}/${name}`).set(auth(who)).send(body);
  const onHand = async (productId: string, warehouseId: string): Promise<string> =>
    (await prisma.stockBalance.findUniqueOrThrow({ where: { productId_warehouseId: { productId, warehouseId } } })).qtyOnHand.toString();
  const journalOf = async (refId: string) => {
    const entry = await prisma.journalEntry.findFirst({ where: { source: 'STOCK_ADJUSTMENT', refId }, include: { lines: { include: { account: true } } } });
    return entry?.lines.map((l) => [l.account.code, l.debit.toString(), l.credit.toString()]).sort();
  };

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    engine = app.get(StockEngine);
    warehouseUser = await sessionFor(app, prisma, ['WAREHOUSE'], users);
    manager = await sessionFor(app, prisma, ['MANAGER'], users);
    const setting = await prisma.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    today = todayIn(setting.timezone);
  });

  afterAll(async () => {
    await softDeleteTagged(prisma, { products, warehouses });
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  it('WAREHOUSE membuat ADJ: nomor ADJ-YYYYMM-NNNN, systemQty "10", differenceQty "-2", unitCost = avg', async () => {
    const { p, w } = await fixture('10', '1000');
    const res = await createAdj({ warehouseId: w.id, lines: [{ productId: p.id, countedQty: '8' }] }).expect(201);
    expect(res.body.data.number).toMatch(new RegExp(`^ADJ-${today.slice(0, 4)}${today.slice(5, 7)}-\\d{4}$`));
    expect(res.body.data.status).toBe('DRAFT');
    expect(res.body.data.lines[0]).toMatchObject({ systemQty: '10', countedQty: '8', differenceQty: '-2', unitCost: '1000' });
    expect(res.body.data.lines[0].product.sku).toBe(p.sku);
    const detail = await http().get(`/api/v1/stock-adjustments/${res.body.data.id}`).set(auth(warehouseUser)).expect(200);
    expect(detail.body.data.warehouse.code).toBe(w.code);
  });

  it('tanggal besok → 422; produk duplikat → 422; gudang nonaktif → 422', async () => {
    const { p, w } = await fixture('0', '0');
    const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    await createAdj({ date: tomorrow, warehouseId: w.id, lines: [{ productId: p.id, countedQty: '1' }] }).expect(422);
    await createAdj({
      warehouseId: w.id,
      lines: [
        { productId: p.id, countedQty: '1' },
        { productId: p.id, countedQty: '2' },
      ],
    }).expect(422);
    const off = await createTestWarehouse(prisma, { isActive: false });
    warehouses.push(off.id);
    await createAdj({ warehouseId: off.id, lines: [{ productId: p.id, countedQty: '1' }] }).expect(422);
    await createAdj({ warehouseId: w.id, lines: [] }).expect(400);
  });

  it('PATCH DRAFT mengganti baris; PATCH setelah submit → 409; DELETE DRAFT → soft delete', async () => {
    const { p, w } = await fixture('5', '100');
    const adj = (await createAdj({ warehouseId: w.id, lines: [{ productId: p.id, countedQty: '5' }] }).expect(201)).body.data;
    const upd = await http()
      .patch(`/api/v1/stock-adjustments/${adj.id}`)
      .set(auth(warehouseUser))
      .send({ reason: 'Revisi', lines: [{ productId: p.id, countedQty: '6', unitCost: '150' }] })
      .expect(200);
    expect(upd.body.data.reason).toBe('Revisi');
    expect(upd.body.data.lines).toHaveLength(1);
    expect(upd.body.data.lines[0]).toMatchObject({ countedQty: '6', differenceQty: '1', unitCost: '150' });
    await action(adj.id, 'submit', warehouseUser).expect(200);
    await http().patch(`/api/v1/stock-adjustments/${adj.id}`).set(auth(warehouseUser)).send({ reason: 'x' }).expect(409);
    await http().delete(`/api/v1/stock-adjustments/${adj.id}`).set(auth(warehouseUser)).expect(409);

    const draft = (await createAdj({ warehouseId: w.id, lines: [{ productId: p.id, countedQty: '5' }] }).expect(201)).body.data;
    await http().delete(`/api/v1/stock-adjustments/${draft.id}`).set(auth(warehouseUser)).expect(200);
    await http().get(`/api/v1/stock-adjustments/${draft.id}`).set(auth(warehouseUser)).expect(404);
  });

  it('WAREHOUSE approve → 403 (permission); MANAGER approve dokumen buatannya sendiri → 403', async () => {
    const { p, w } = await fixture('5', '100');
    const adj = (await createAdj({ warehouseId: w.id, lines: [{ productId: p.id, countedQty: '4' }] }).expect(201)).body.data;
    await action(adj.id, 'submit', warehouseUser).expect(200);
    await action(adj.id, 'approve', warehouseUser).expect(403);

    const own = (await createAdj({ warehouseId: w.id, lines: [{ productId: p.id, countedQty: '4' }] }, manager).expect(201)).body.data;
    await action(own.id, 'submit', manager).expect(200);
    const res = await action(own.id, 'approve', manager).expect(403);
    expect(res.body.message).toBe('Penyetuju tidak boleh pembuat dokumen');
  });

  it('approve selisih negatif: stok 8, movement ADJUSTMENT -2 @avg, jurnal D 5-2000 / K 1-1400 = 2×avg', async () => {
    const { p, w } = await fixture('10', '1000');
    const adj = (await createAdj({ warehouseId: w.id, lines: [{ productId: p.id, countedQty: '8' }] }).expect(201)).body.data;
    await action(adj.id, 'submit', warehouseUser).expect(200);
    const res = await action(adj.id, 'approve', manager).expect(200);
    expect(res.body.data.status).toBe('APPROVED');
    expect(res.body.data.approvedById).toBe(manager.id);
    expect(await onHand(p.id, w.id)).toBe('8');
    const moves = await prisma.stockMovement.findMany({ where: { refId: adj.id } });
    expect(moves.map((m) => [m.type, m.qtyChange.toString(), m.unitCost.toString(), m.refNumber])).toEqual([
      ['ADJUSTMENT', '-2', '1000', adj.number],
    ]);
    expect(await journalOf(adj.id)).toEqual([
      ['1-1400', '0', '2000'],
      ['5-2000', '2000', '0'],
    ]);
    const audit = await prisma.auditLog.count({ where: { entityType: 'StockAdjustment', entityId: adj.id, action: 'APPROVE' } });
    expect(audit).toBe(1);
  });

  it('stok bergerak setelah draft (IN +5) → approve menghitung ulang: differenceQty "-7", onHand = countedQty', async () => {
    const { p, w } = await fixture('10', '1000');
    const adj = (await createAdj({ warehouseId: w.id, lines: [{ productId: p.id, countedQty: '8' }] }).expect(201)).body.data;
    await action(adj.id, 'submit', warehouseUser).expect(200);
    await seedStock(engine, prisma, p.id, w.id, '5', '1000');
    const res = await action(adj.id, 'approve', manager).expect(200);
    expect(res.body.data.lines[0]).toMatchObject({ systemQty: '15', countedQty: '8', differenceQty: '-7' });
    expect(await onHand(p.id, w.id)).toBe('8');
  });

  it('countedQty di bawah reserved → approve 422 dan status tetap SUBMITTED, tanpa movement', async () => {
    const { p, w } = await fixture('10', '1000');
    await prisma.$transaction((tx) =>
      engine.apply(tx, { refType: 'SALES_ORDER', refId: randomUUID(), refNumber: 'SO-TEST', date: new Date() }, [
        { kind: 'RESERVE', productId: p.id, warehouseId: w.id, qty: new Prisma.Decimal(6) },
      ]),
    );
    const adj = (await createAdj({ warehouseId: w.id, lines: [{ productId: p.id, countedQty: '5' }] }).expect(201)).body.data;
    await action(adj.id, 'submit', warehouseUser).expect(200);
    const res = await action(adj.id, 'approve', manager).expect(422);
    expect(res.body.message).toBe('Hitungan fisik di bawah stok yang dicadangkan');
    const after = await http().get(`/api/v1/stock-adjustments/${adj.id}`).set(auth(manager)).expect(200);
    expect(after.body.data.status).toBe('SUBMITTED');
    expect(await prisma.stockMovement.count({ where: { refId: adj.id } })).toBe(0);
  });

  it('selisih positif dengan unitCost "2000" memperbarui avg dan jurnal D 1-1400 / K 5-2000', async () => {
    const { p, w } = await fixture('10', '1000');
    const adj = (
      await createAdj({ warehouseId: w.id, lines: [{ productId: p.id, countedQty: '20', unitCost: '2000' }] }).expect(201)
    ).body.data;
    await action(adj.id, 'submit', warehouseUser).expect(200);
    await action(adj.id, 'approve', manager).expect(200);
    const product = await prisma.product.findUniqueOrThrow({ where: { id: p.id } });
    expect(product.avgCost.toString()).toBe('1500');
    expect(await journalOf(adj.id)).toEqual([
      ['1-1400', '20000', '0'],
      ['5-2000', '0', '20000'],
    ]);
  });

  it('dua approve paralel → satu 200, satu 409; hanya satu set movement', async () => {
    const { p, w } = await fixture('10', '1000');
    const adj = (await createAdj({ warehouseId: w.id, lines: [{ productId: p.id, countedQty: '7' }] }).expect(201)).body.data;
    await action(adj.id, 'submit', warehouseUser).expect(200);
    const [a, b] = await Promise.all([action(adj.id, 'approve', manager), action(adj.id, 'approve', manager)]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(await prisma.stockMovement.count({ where: { refId: adj.id } })).toBe(1);
    expect(await prisma.journalEntry.count({ where: { refId: adj.id } })).toBe(1);
    expect(await onHand(p.id, w.id)).toBe('7');
  });

  it('reject dan cancel mengikuti state machine; approve setelah cancel → 409', async () => {
    const { p, w } = await fixture('3', '100');
    const r = (await createAdj({ warehouseId: w.id, lines: [{ productId: p.id, countedQty: '2' }] }).expect(201)).body.data;
    await action(r.id, 'reject', manager).expect(409);
    await action(r.id, 'submit', warehouseUser).expect(200);
    const rejected = await action(r.id, 'reject', manager, { reason: 'Hitung ulang' }).expect(200);
    expect(rejected.body.data.status).toBe('REJECTED');
    await action(r.id, 'cancel', warehouseUser).expect(409);

    const c = (await createAdj({ warehouseId: w.id, lines: [{ productId: p.id, countedQty: '2' }] }).expect(201)).body.data;
    await action(c.id, 'submit', warehouseUser).expect(200);
    await action(c.id, 'cancel', warehouseUser).expect(200);
    await action(c.id, 'approve', manager).expect(409);
    const list = await http().get('/api/v1/stock-adjustments').query({ warehouseId: w.id, status: 'CANCELLED' }).set(auth(manager)).expect(200);
    expect((list.body.data as { id: string }[]).map((x) => x.id)).toEqual([c.id]);
  });
});
