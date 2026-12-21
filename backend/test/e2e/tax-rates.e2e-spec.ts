import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { softDeleteTagged, testTag } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';

describe('tarif pajak', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let manager: Session;
  let purchasing: Session;
  const users: string[] = [];
  const taxRates: string[] = [];
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const http = () => request(app.getHttpServer());
  const payload = () => ({
    code: `TX_${testTag()}`,
    name: 'PPN Uji',
    ratePercent: '12',
    dppNumerator: 11,
    dppDenominator: 12,
    validFrom: '2025-01-01',
  });

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    manager = await sessionFor(app, prisma, ['MANAGER'], users);
    purchasing = await sessionFor(app, prisma, ['PURCHASING'], users);
  });

  afterAll(async () => {
    await softDeleteTagged(prisma, { taxRates });
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  it('POST tarif baru; PATCH ratePercent → 400; PATCH name/validTo → 200', async () => {
    const res = await http().post('/api/v1/tax-rates').set(auth(manager)).send(payload()).expect(201);
    taxRates.push(res.body.data.id as string);
    expect(res.body.data.ratePercent).toBe('12');
    await http().patch(`/api/v1/tax-rates/${res.body.data.id}`).set(auth(manager)).send({ ratePercent: '11' }).expect(400);
    const upd = await http()
      .patch(`/api/v1/tax-rates/${res.body.data.id}`)
      .set(auth(manager))
      .send({ name: 'PPN Uji 2', validTo: '2025-12-31' })
      .expect(200);
    expect(upd.body.data.name).toBe('PPN Uji 2');
    await http().patch(`/api/v1/tax-rates/${res.body.data.id}`).set(auth(manager)).send({ validTo: '2024-12-31' }).expect(422);
  });

  it('numerator > denominator → 422; ratePercent 3 desimal → 400', async () => {
    await http().post('/api/v1/tax-rates').set(auth(manager)).send({ ...payload(), dppNumerator: 13 }).expect(422);
    await http().post('/api/v1/tax-rates').set(auth(manager)).send({ ...payload(), ratePercent: '11.125' }).expect(400);
  });

  it('nonaktifkan tarif default → 409', async () => {
    const setting = await prisma.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    expect(setting.defaultTaxRateId).not.toBeNull();
    const res = await http()
      .patch(`/api/v1/tax-rates/${setting.defaultTaxRateId}`)
      .set(auth(manager))
      .send({ isActive: false })
      .expect(409);
    expect(res.body.message).toBe('Tarif pajak default tidak bisa dinonaktifkan');
  });

  it('PURCHASING boleh GET, POST → 403', async () => {
    await http().get('/api/v1/tax-rates').set(auth(purchasing)).expect(200);
    await http().post('/api/v1/tax-rates').set(auth(purchasing)).send(payload()).expect(403);
  });
});
