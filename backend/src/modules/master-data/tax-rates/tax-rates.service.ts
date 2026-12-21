import { ConflictException, Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import { toPageMeta, type Paginated } from '../../../common/pagination/paginate';
import { parseDateOnly } from '../../../common/validation/date-only';
import { Prisma, type TaxRate } from '../../../generated/prisma/client';
import { AuditService } from '../../../core/audit/audit.service';
import { PrismaService } from '../../../core/prisma/prisma.service';
import { actorId } from '../shared';
import type { CreateTaxRateDto, ListTaxRatesQuery, UpdateTaxRateDto } from './dto/tax-rate.dto';

const INVALID_RANGE = 'validTo tidak boleh sebelum validFrom';

@Injectable()
export class TaxRatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListTaxRatesQuery): Promise<Paginated<TaxRate>> {
    const where: Prisma.TaxRateWhereInput = { deletedAt: null, isActive: query.isActive };
    if (query.search) {
      where.OR = [
        { code: { contains: query.search, mode: 'insensitive' } },
        { name: { contains: query.search, mode: 'insensitive' } },
      ];
    }
    const [items, total] = await this.prisma.$transaction([
      this.prisma.taxRate.findMany({ where, orderBy: { [query.sortBy]: query.sortOrder }, skip: query.skip, take: query.limit }),
      this.prisma.taxRate.count({ where }),
    ]);
    return { items, meta: toPageMeta(query.page, query.limit, total) };
  }

  async findOne(id: string, db: Prisma.TransactionClient | PrismaService = this.prisma): Promise<TaxRate> {
    const rate = await db.taxRate.findFirst({ where: { id, deletedAt: null } });
    if (!rate) throw new NotFoundException('Tarif pajak tidak ditemukan');
    return rate;
  }

  create(dto: CreateTaxRateDto): Promise<TaxRate> {
    if (dto.dppNumerator > dto.dppDenominator) {
      throw new UnprocessableEntityException('Pembilang DPP tidak boleh lebih besar dari penyebut');
    }
    if (dto.validTo && dto.validTo < dto.validFrom) throw new UnprocessableEntityException(INVALID_RANGE);
    return this.prisma.$transaction(async (tx) => {
      const rate = await tx.taxRate.create({
        data: {
          code: dto.code,
          name: dto.name,
          ratePercent: new Prisma.Decimal(dto.ratePercent),
          dppNumerator: dto.dppNumerator,
          dppDenominator: dto.dppDenominator,
          validFrom: parseDateOnly(dto.validFrom),
          validTo: dto.validTo ? parseDateOnly(dto.validTo) : null,
          createdById: actorId(),
          updatedById: actorId(),
        },
      });
      await this.audit.record(tx, { action: 'CREATE', entityType: 'TaxRate', entityId: rate.id, after: rate });
      return rate;
    });
  }

  update(id: string, dto: UpdateTaxRateDto): Promise<TaxRate> {
    return this.prisma.$transaction(async (tx) => {
      const before = await this.findOne(id, tx);
      const validTo = dto.validTo === undefined ? undefined : dto.validTo === null ? null : parseDateOnly(dto.validTo);
      if (validTo && validTo < before.validFrom) throw new UnprocessableEntityException(INVALID_RANGE);
      if (dto.isActive === false && before.isActive) {
        const isDefault = await tx.companySetting.count({ where: { id: 1, defaultTaxRateId: id } });
        if (isDefault > 0) throw new ConflictException('Tarif pajak default tidak bisa dinonaktifkan');
      }
      const after = await tx.taxRate.update({
        where: { id },
        data: { name: dto.name, validTo, isActive: dto.isActive, updatedById: actorId() },
      });
      await this.audit.record(tx, { action: 'UPDATE', entityType: 'TaxRate', entityId: id, before, after });
      return after;
    });
  }
}
