import { UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import type { TaxIdType } from '../../../generated/prisma/enums';
import type { ListPartnersQuery } from './dto/partner.dto';

type TaxState = { isPkp?: boolean; taxIdType?: TaxIdType | null };

/** Nilai akhir (data lama + perubahan): PKP wajib ber-NPWP. */
export function assertPkpHasNpwp(before: TaxState, change: TaxState): void {
  const isPkp = change.isPkp ?? before.isPkp ?? false;
  const taxIdType = change.taxIdType ?? before.taxIdType ?? null;
  if (isPkp && taxIdType !== 'NPWP') throw new UnprocessableEntityException('PKP wajib memiliki NPWP');
}

/** Ringkasan kategori yang disertakan di response customer/supplier. */
export const withPartnerCategory = { partnerCategory: { select: { id: true, code: true, name: true } } } as const;

export function partnerWhere(query: ListPartnersQuery): Prisma.SupplierWhereInput & Prisma.CustomerWhereInput {
  const where: Prisma.SupplierWhereInput & Prisma.CustomerWhereInput = {
    deletedAt: null,
    isActive: query.isActive,
    partnerCategoryId: query.partnerCategoryId,
  };
  if (query.search) {
    const contains = { contains: query.search, mode: 'insensitive' as const };
    where.OR = [{ code: contains }, { name: contains }, { taxIdNumber: contains }, { city: contains }];
  }
  return where;
}
