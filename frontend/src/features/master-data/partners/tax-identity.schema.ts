import { z } from 'zod';

export const TAX_ID_TYPES = ['NPWP', 'NIK', 'PASPOR', 'LAINNYA'] as const;
export type TaxIdType = (typeof TAX_ID_TYPES)[number];

export const partnerBaseSchema = z
  .object({
    code: z.string().trim().min(1, 'Kode wajib diisi').max(30),
    name: z.string().trim().min(1, 'Nama wajib diisi').max(200),
    address: z.string().max(500).optional(),
    city: z.string().max(100).optional(),
    phone: z.string().max(30).optional(),
    email: z.string().max(150).optional(),
    contactPerson: z.string().max(150).optional(),
    taxIdType: z.enum(['', ...TAX_ID_TYPES]),
    taxIdNumber: z.string().max(30).optional(),
    nitku: z.string().max(22).optional(),
    isPkp: z.boolean(),
    isActive: z.boolean(),
  })
  .superRefine((val, ctx) => {
    const hasType = val.taxIdType !== '';
    const num = (val.taxIdNumber ?? '').trim();
    const hasNum = num !== '';
    if (hasType !== hasNum) {
      ctx.addIssue({ code: 'custom', path: ['taxIdNumber'], message: 'Jenis dan nomor identitas pajak wajib diisi berpasangan' });
    }
    if (hasType && hasNum) {
      if ((val.taxIdType === 'NPWP' || val.taxIdType === 'NIK') && !/^\d{16}$/.test(num)) {
        ctx.addIssue({ code: 'custom', path: ['taxIdNumber'], message: `${val.taxIdType} harus 16 digit angka` });
      }
      if (val.taxIdType === 'PASPOR' && !/^[A-Z0-9]{5,20}$/.test(num)) {
        ctx.addIssue({ code: 'custom', path: ['taxIdNumber'], message: 'Paspor 5-20 huruf besar/angka' });
      }
    }
    if (val.isPkp && val.taxIdType !== 'NPWP') {
      ctx.addIssue({ code: 'custom', path: ['taxIdType'], message: 'PKP wajib menggunakan NPWP 16 digit' });
    }
    const nitku = (val.nitku ?? '').trim();
    if (nitku && !/^\d{22}$/.test(nitku)) {
      ctx.addIssue({ code: 'custom', path: ['nitku'], message: 'NITKU harus 22 digit angka' });
    }
  });

export type PartnerBaseValues = z.infer<typeof partnerBaseSchema>;

export function buildPartnerPayload(v: PartnerBaseValues): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    code: v.code.trim().toUpperCase(),
    name: v.name.trim(),
    isPkp: v.isPkp,
    isActive: v.isActive,
  };
  if (v.address?.trim()) payload.address = v.address.trim();
  if (v.city?.trim()) payload.city = v.city.trim();
  if (v.phone?.trim()) payload.phone = v.phone.trim();
  if (v.email?.trim()) payload.email = v.email.trim();
  if (v.contactPerson?.trim()) payload.contactPerson = v.contactPerson.trim();
  if (v.taxIdType && v.taxIdNumber?.trim()) {
    payload.taxIdType = v.taxIdType;
    payload.taxIdNumber = v.taxIdNumber.trim();
  }
  if (v.nitku?.trim()) payload.nitku = v.nitku.trim();
  return payload;
}
