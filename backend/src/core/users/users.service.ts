import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { toPageMeta, type Paginated } from '../../common/pagination/paginate';
import type { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { PasswordService } from '../auth/password.service';
import { PrismaService } from '../prisma/prisma.service';
import { RequestContext } from '../request-context/request-context';
import type { CreateUserDto } from './dto/create-user.dto';
import type { ListUsersQuery } from './dto/list-users.query';
import type { UpdateUserDto } from './dto/update-user.dto';
import { USER_VIEW_SELECT, type UserView } from './user.presenter';

const LAST_ADMIN_MESSAGE = 'Minimal harus ada satu SUPER_ADMIN aktif';

@Injectable()
export class UsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly passwords: PasswordService,
  ) {}

  async list(query: ListUsersQuery): Promise<Paginated<UserView>> {
    const where: Prisma.UserWhereInput = { deletedAt: null };
    if (query.search) {
      where.OR = [
        { username: { contains: query.search, mode: 'insensitive' } },
        { email: { contains: query.search, mode: 'insensitive' } },
        { fullName: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    if (query.isActive !== undefined) where.isActive = query.isActive;
    if (query.role) where.roles = { has: query.role };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: USER_VIEW_SELECT,
        orderBy: { [query.sortBy]: query.sortOrder },
        skip: query.skip,
        take: query.limit,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string): Promise<UserView> {
    const user = await this.prisma.user.findFirst({ where: { id, deletedAt: null }, select: USER_VIEW_SELECT });
    if (!user) throw new NotFoundException('User tidak ditemukan');
    return user;
  }

  async create(dto: CreateUserDto): Promise<UserView> {
    const passwordHash = await this.passwords.hash(dto.password);
    const actorId = RequestContext.get()?.userId ?? null;
    return this.prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          username: dto.username,
          email: dto.email,
          fullName: dto.fullName,
          roles: dto.roles,
          passwordHash,
          createdById: actorId,
          updatedById: actorId,
        },
        select: USER_VIEW_SELECT,
      });
      await this.audit.record(tx, { action: 'CREATE', entityType: 'User', entityId: user.id, after: user });
      return user;
    });
  }

  /** `db` opsional agar bisa dijalankan di dalam transaksi pemanggil (dipakai test). */
  async update(id: string, dto: UpdateUserDto, db?: Prisma.TransactionClient): Promise<UserView> {
    const run = (tx: Prisma.TransactionClient): Promise<UserView> => this.updateIn(tx, id, dto);
    return db ? run(db) : this.prisma.$transaction(run);
  }

  async resetPassword(id: string, newPassword: string): Promise<void> {
    const passwordHash = await this.passwords.hash(newPassword);
    await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findFirst({ where: { id, deletedAt: null }, select: { id: true } });
      if (!user) throw new NotFoundException('User tidak ditemukan');
      await tx.user.update({
        where: { id },
        data: { passwordHash, failedLoginCount: 0, lockedUntil: null, updatedById: RequestContext.get()?.userId ?? null },
      });
      await tx.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.record(tx, { action: 'UPDATE', entityType: 'User', entityId: id, after: { passwordReset: true } });
    });
  }

  private async updateIn(tx: Prisma.TransactionClient, id: string, dto: UpdateUserDto): Promise<UserView> {
    const before = await tx.user.findFirst({ where: { id, deletedAt: null }, select: USER_VIEW_SELECT });
    if (!before) throw new NotFoundException('User tidak ditemukan');

    const wasActiveAdmin = before.isActive && before.roles.includes('SUPER_ADMIN');
    const willBeActiveAdmin = (dto.isActive ?? before.isActive) && (dto.roles ?? before.roles).includes('SUPER_ADMIN');
    if (wasActiveAdmin && !willBeActiveAdmin) {
      await this.assertAnotherActiveAdmin(tx, id);
    }

    const after = await tx.user.update({
      where: { id },
      data: {
        email: dto.email,
        fullName: dto.fullName,
        roles: dto.roles,
        isActive: dto.isActive,
        updatedById: RequestContext.get()?.userId ?? null,
      },
      select: USER_VIEW_SELECT,
    });
    if (before.isActive && !after.isActive) {
      await tx.refreshToken.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    await this.audit.record(tx, { action: 'UPDATE', entityType: 'User', entityId: id, before, after });
    return after;
  }

  /** Mengunci baris SUPER_ADMIN aktif agar dua permintaan paralel tidak menghapus admin terakhir. */
  private async assertAnotherActiveAdmin(tx: Prisma.TransactionClient, excludeId: string): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "users"
      WHERE "is_active" = true AND "deleted_at" IS NULL AND 'SUPER_ADMIN' = ANY("roles")
      FOR UPDATE`;
    if (!rows.some((row) => row.id !== excludeId)) {
      throw new ConflictException(LAST_ADMIN_MESSAGE);
    }
  }
}
