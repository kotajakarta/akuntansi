import { UnprocessableEntityException } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { todayIn } from '../../src/common/validation/date-only';
import { GoodsReceiptsService } from '../../src/modules/purchasing/goods-receipts/goods-receipts.service';
import { sessionFor, type Session } from '../helpers/auth-session';
import { createE2eApp } from '../helpers/e2e-app';
import { createTestProduct, createTestWarehouse, softDeleteTagged } from '../helpers/master-fixtures';
import { createTestPrisma } from '../helpers/prisma-test-client';
import { deleteTestUsers } from '../helpers/test-users';
import { approvedPurchaseOrder, createTestSupplier } from '../helpers/trade-fixtures';

describe('purchasing concurrency', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let grnService: GoodsReceiptsService;
  let purchasing: Session;
  let manager: Session;
  let today: string;
  let pcsUomId: string;
  const users: string[] = [];
  const products: string[] = [];
  const warehouses: string[] = [];
  const suppliers: string[] = [];

  beforeAll(async () => {
    prisma = createTestPrisma();
    app = await createE2eApp();
    grnService = app.get(GoodsReceiptsService);
    purchasing = await sessionFor(app, prisma, ['PURCHASING'], users);
    manager = await sessionFor(app, prisma, ['MANAGER'], users);
    const setting = await prisma.companySetting.findUniqueOrThrow({ where: { id: 1 } });
    today = todayIn(setting.timezone);
    pcsUomId = (await prisma.uom.findFirstOrThrow({ where: { code: 'PCS', deletedAt: null } })).id;
  });

  afterAll(async () => {
    await softDeleteTagged(prisma, { products, warehouses, suppliers });
    await deleteTestUsers(prisma, users);
    await app.close();
    await prisma.$disconnect();
  });

  it('dua GRN DRAFT masing-masing 6 dari sisa 10 di-post paralel → satu sukses, satu 422; receivedBaseQty akhir 6', async () => {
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
      lines: [{ productId: product.id, uomId: pcsUomId, qty: '10', unitPrice: '1000' }],
    });
    const poLineId = po.lines[0]!.id;

    const grn1 = await grnService.create({ purchaseOrderId: po.id, date: today, lines: [{ purchaseOrderLineId: poLineId, qty: '6' }] });
    const grn2 = await grnService.create({ purchaseOrderId: po.id, date: today, lines: [{ purchaseOrderLineId: poLineId, qty: '6' }] });

    const results = await Promise.allSettled([grnService.post(grn1.id), grnService.post(grn2.id)]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const fail = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(fail).toHaveLength(1);
    expect(fail[0]?.reason).toBeInstanceOf(UnprocessableEntityException);

    const line = await prisma.purchaseOrderLine.findUniqueOrThrow({ where: { id: poLineId } });
    expect(line.receivedBaseQty.toString()).toBe('6');
  });
});
