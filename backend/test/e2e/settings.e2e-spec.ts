import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { CompanySetting, PrismaClient } from '../../src/generated/prisma/client';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';

describe('pengaturan perusahaan', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let admin: Session;
  let sales: Session;
  let original: CompanySetting;
  const created: string[] = [];
  const auth = (s: Session) => ({ Authorization: `Bearer ${s.token}` });
  const patch = (s: Session, body: Record<string, unknown>) =>
    request(app.getHttpServer()).patch('/api/v1/settings/company').set(auth(s)).send(body);

  beforeAll(async () => {
    prisma = createTestPrisma();
    original = await prisma.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    app = await createE2eApp();
    admin = await sessionFor(app, prisma, ['SUPER_ADMIN'], created);
    sales = await sessionFor(app, prisma, ['SALES'], created);
  });

  afterAll(async () => {
    // Kembalikan data asli company_settings.
    const { id: _id, createdAt: _c, updatedAt: _u, ...restore } = original;
    await prisma.companySetting.update({ where: { id: 1 }, data: restore });
    await app.close();
    await deleteTestUsers(prisma, created);
    await prisma.$disconnect();
  });

  it('semua role bisa GET; SALES tidak bisa PATCH (403)', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/settings/company').set(auth(sales)).expect(200);
    expect(res.body.data).toMatchObject({ id: 1, name: original.name });
    expect(res.body.data.defaultTaxRate).toMatchObject({ code: 'PPN12_DPP1112' });
    await patch(sales, { name: 'PT Coba' }).expect(403);
  });

  it('PATCH oleh SUPER_ADMIN menyimpan dan mencatat audit before/after', async () => {
    const res = await patch(admin, { name: 'PT Uji Coba Sejahtera', npwp: '0123456789012345', isPkp: true }).expect(200);
    expect(res.body.data).toMatchObject({ name: 'PT Uji Coba Sejahtera', npwp: '0123456789012345', isPkp: true });
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { action: 'UPDATE', entityType: 'CompanySetting', actorId: admin.id },
      orderBy: { createdAt: 'desc' },
    });
    expect((audit.before as { name: string }).name).toBe(original.name);
    expect((audit.after as { name: string }).name).toBe('PT Uji Coba Sejahtera');
  });

  it('NPWP 15 digit → 400; NITKU 22 digit diterima', async () => {
    await patch(admin, { npwp: '012345678901234' }).expect(400);
    await patch(admin, { nitku: '0123456789012345000000' }).expect(200);
  });

  it('logoPath dan id ditolak sebagai field asing', async () => {
    await patch(admin, { logoPath: '/etc/passwd' }).expect(400);
    await patch(admin, { id: 2 }).expect(400);
  });

  it('timezone di luar daftar dan poApprovalThreshold negatif → 400', async () => {
    await patch(admin, { timezone: 'Europe/London' }).expect(400);
    await patch(admin, { poApprovalThreshold: '-1' }).expect(400);
    const ok = await patch(admin, { poApprovalThreshold: '50000000.50' }).expect(200);
    expect(ok.body.data.poApprovalThreshold).toBe('50000000.5');
  });

  it('defaultTaxRateId ke tarif nonaktif → 422', async () => {
    const inactive = await prisma.taxRate.findUniqueOrThrow({ where: { code: 'PPN11' } });
    await patch(admin, { defaultTaxRateId: inactive.id }).expect(422);
  });
});
