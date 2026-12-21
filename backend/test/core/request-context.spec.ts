import { setTimeout as sleep } from 'node:timers/promises';
import { Prisma } from '../../src/generated/prisma/client';
import { sanitizeForAudit } from '../../src/core/audit/audit.service';
import { RequestContext, type RequestContextData } from '../../src/core/request-context/request-context';

const ctx = (userId: string | null): RequestContextData => ({ requestId: 'r', userId, ipAddress: '10.0.0.1', userAgent: 'jest' });

describe('RequestContext', () => {
  it('get() null di luar run', () => {
    expect(RequestContext.get()).toBeNull();
  });

  it('data terisolasi antar run paralel', async () => {
    const seen = await Promise.all([
      RequestContext.run(ctx('a'), async () => {
        await sleep(20);
        return RequestContext.get()?.userId;
      }),
      RequestContext.run(ctx('b'), async () => {
        await sleep(5);
        return RequestContext.get()?.userId;
      }),
    ]);
    expect(seen).toEqual(['a', 'b']);
  });

  it('setUserId mengubah konteks aktif saja', () => {
    RequestContext.run(ctx(null), () => {
      RequestContext.setUserId('u-1');
      expect(RequestContext.get()?.userId).toBe('u-1');
    });
    expect(RequestContext.get()).toBeNull();
  });
});

describe('sanitizeForAudit', () => {
  it('membuang field rahasia bersarang dan mengubah Decimal/Date ke string', () => {
    const result = sanitizeForAudit({
      username: 'budi',
      passwordHash: '$argon2id$x',
      nested: { tokenHash: 'abc', refreshToken: 'r', password: 'p', token: 't', keep: 1 },
      price: new Prisma.Decimal('1500.50'),
      at: new Date('2026-12-21T00:00:00Z'),
      list: [{ passwordHash: 'h', name: 'x' }],
    });
    expect(result).toEqual({
      username: 'budi',
      nested: { keep: 1 },
      price: '1500.5',
      at: '2026-12-21T00:00:00.000Z',
      list: [{ name: 'x' }],
    });
  });

  it('undefined/null → null', () => {
    expect(sanitizeForAudit(undefined)).toBeNull();
    expect(sanitizeForAudit(null)).toBeNull();
  });
});
