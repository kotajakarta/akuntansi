import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RequestContext } from '../request-context/request-context';
import type { UpdateCompanySettingDto } from './dto/update-company-setting.dto';

const SETTING_INCLUDE = { defaultTaxRate: { select: { id: true, code: true, name: true } } } as const;

export type CompanySettingView = Prisma.CompanySettingGetPayload<{ include: typeof SETTING_INCLUDE }>;

@Injectable()
export class SettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  get(): Promise<CompanySettingView> {
    return this.prisma.companySetting.findUniqueOrThrow({ where: { id: 1 }, include: SETTING_INCLUDE });
  }

  async update(dto: UpdateCompanySettingDto): Promise<CompanySettingView> {
    return this.prisma.$transaction(async (tx) => {
      if (dto.defaultTaxRateId) {
        const rate = await tx.taxRate.findFirst({ where: { id: dto.defaultTaxRateId, isActive: true, deletedAt: null } });
        if (!rate) throw new UnprocessableEntityException('Tarif pajak default harus tarif yang aktif');
      }
      const before = await tx.companySetting.findUniqueOrThrow({ where: { id: 1 } });
      const after = await tx.companySetting.update({
        where: { id: 1 },
        data: { ...dto, updatedById: RequestContext.get()?.userId ?? null },
        include: SETTING_INCLUDE,
      });
      await this.audit.record(tx, { action: 'UPDATE', entityType: 'CompanySetting', entityId: '1', before, after });
      return after;
    });
  }
}
