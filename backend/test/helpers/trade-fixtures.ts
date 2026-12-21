import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { Customer, PrismaClient, Supplier } from '../../src/generated/prisma/client';
import { Prisma } from '../../src/generated/prisma/client';
import type { PurchaseOrderView } from '../../src/modules/purchasing/purchase-orders/purchase-orders.service';
import type { SalesOrderView } from '../../src/modules/sales/sales-orders/sales-orders.service';
import type { Session } from './auth-session';
import { testTag } from './master-fixtures';

type Db = PrismaClient | Prisma.TransactionClient;

export async function createTestSupplier(
  db: Db,
  opts: { isPkp?: boolean; paymentTermDays?: number } = {},
): Promise<Supplier> {
  const code = testTag();
  const isPkp = opts.isPkp ?? true;
  return db.supplier.create({
    data: {
      code,
      name: `Supplier ${code}`,
      isPkp,
      taxIdType: isPkp ? 'NPWP' : null,
      taxIdNumber: isPkp ? '0123456789012345' : null,
      paymentTermDays: opts.paymentTermDays ?? 30,
    },
  });
}

export async function createTestCustomer(
  db: Db,
  opts: { isPkp?: boolean; creditLimit?: string; paymentTermDays?: number; priceListId?: string } = {},
): Promise<Customer> {
  const code = testTag();
  const isPkp = opts.isPkp ?? false;
  return db.customer.create({
    data: {
      code,
      name: `Customer ${code}`,
      address: `Jl. Test ${code}`,
      isPkp,
      taxIdType: isPkp ? 'NPWP' : null,
      taxIdNumber: isPkp ? '0987654321098765' : null,
      creditLimit: new Prisma.Decimal(opts.creditLimit ?? '0'),
      paymentTermDays: opts.paymentTermDays ?? 14,
      priceListId: opts.priceListId ?? null,
    },
  });
}

/** Mengambil ID tarif PPN seed yang aktif dan berlaku hari ini. */
export async function ppnTaxRateId(db: Db): Promise<string> {
  const rate = await db.taxRate.findFirst({
    where: { code: 'PPN12_DPP1112', deletedAt: null, isActive: true },
    select: { id: true },
  });
  if (!rate) throw new Error('Tarif pajak seed PPN12_DPP1112 tidak ditemukan');
  return rate.id;
}

export async function approvedPurchaseOrder(
  app: INestApplication,
  sessions: { purchasing: Session; manager: Session },
  body: Record<string, unknown>,
): Promise<PurchaseOrderView> {
  const http = request(app.getHttpServer());
  const created = await http
    .post('/api/v1/purchase-orders')
    .set({ Authorization: `Bearer ${sessions.purchasing.token}` })
    .send(body)
    .expect(201);
  const id = created.body.data.id as string;
  const sub = await http
    .post(`/api/v1/purchase-orders/${id}/submit`)
    .set({ Authorization: `Bearer ${sessions.purchasing.token}` })
    .expect(200);
  if (sub.body.data.status === 'APPROVED') return sub.body.data as PurchaseOrderView;
  const approved = await http
    .post(`/api/v1/purchase-orders/${id}/approve`)
    .set({ Authorization: `Bearer ${sessions.manager.token}` })
    .expect(200);
  return approved.body.data as PurchaseOrderView;
}

export async function confirmedSalesOrder(
  app: INestApplication,
  salesSession: Session,
  body: Record<string, unknown>,
): Promise<SalesOrderView> {
  const http = request(app.getHttpServer());
  const created = await http
    .post('/api/v1/sales-orders')
    .set({ Authorization: `Bearer ${salesSession.token}` })
    .send(body)
    .expect(201);
  const confirmed = await http
    .post(`/api/v1/sales-orders/${created.body.data.id}/confirm`)
    .set({ Authorization: `Bearer ${salesSession.token}` })
    .expect(200);
  return confirmed.body.data as SalesOrderView;
}
