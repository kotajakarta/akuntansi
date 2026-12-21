import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import { RequestContext } from '../request-context/request-context';

export type AuditAction =
  | 'CREATE'
  | 'UPDATE'
  | 'DELETE'
  | 'APPROVE'
  | 'REJECT'
  | 'CANCEL'
  | 'CONFIRM'
  | 'POST'
  | 'LOGIN'
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'TOKEN_REUSE';

export type AuditEntry = {
  action: AuditAction;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  actorId?: string | null;
};

const SECRET_KEYS = new Set(['passwordHash', 'password', 'tokenHash', 'token', 'refreshToken']);

/** Menyalin nilai untuk disimpan di JSONB audit: buang rahasia, Decimal/Date → string. */
export function sanitizeForAudit(value: unknown): Prisma.InputJsonValue | null {
  if (value === undefined || value === null) return null;
  if (value instanceof Prisma.Decimal) return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map((item) => sanitizeForAudit(item)) as Prisma.InputJsonArray;
  if (typeof value === 'object') {
    const result: Record<string, Prisma.InputJsonValue | null> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (SECRET_KEYS.has(key) || item === undefined) continue;
      result[key] = sanitizeForAudit(item);
    }
    return result as Prisma.InputJsonObject;
  }
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  return String(value);
}

function toJsonColumn(value: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  const sanitized = sanitizeForAudit(value);
  return sanitized === null ? Prisma.DbNull : sanitized;
}

@Injectable()
export class AuditService {
  /** Ditulis di transaksi yang sama dengan perubahan datanya (spec §7.2). */
  async record(db: Prisma.TransactionClient | PrismaService, entry: AuditEntry): Promise<void> {
    const context = RequestContext.get();
    await db.auditLog.create({
      data: {
        actorId: entry.actorId !== undefined ? entry.actorId : (context?.userId ?? null),
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        before: toJsonColumn(entry.before),
        after: toJsonColumn(entry.after),
        ipAddress: context?.ipAddress ?? null,
        userAgent: context?.userAgent ?? null,
      },
    });
  }
}
