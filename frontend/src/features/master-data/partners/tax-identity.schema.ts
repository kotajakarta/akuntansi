import { z } from 'zod';
import { vmsg, vtext } from '@/lib/i18n/validation';

export const TAX_ID_TYPES = ['NPWP', 'NIK', 'PASPOR', 'LAINNYA'] as const;
export type TaxIdType = (typeof TAX_ID_TYPES)[number];

/** Label tampilan [id, en] untuk tiap jenis identitas pajak; dipakai bersama `bi()`. */
export const TAX_ID_TYPE_LABELS: Readonly<Record<TaxIdType, readonly [string, string]>> = {
  NPWP: ['NPWP', 'NPWP (Tax ID)'],
  NIK: ['NIK', 'NIK (National ID)'],
  PASPOR: ['Paspor', 'Passport'],
  LAINNYA: ['Lainnya', 'Other'],
};

export const partnerBaseSchema = z
  .object({
    code: z.string().trim().min(1, vmsg('Kode wajib diisi', 'Code is required')).max(30),
    name: z.string().trim().min(1, vmsg('Nama wajib diisi', 'Name is required')).max(200),
    address: z.string().max(500).optional(),
    city: z.string().max(100).optional(),
    phone: z.string().max(30).optional(),
    email: z.string().max(150).optional(),
    contactPerson: z.string().max(150).optional(),
    taxIdType: z.enum(['', ...TAX_ID_TYPES]),
    partnerCategoryId: z.string(),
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
      ctx.addIssue({ code: 'custom', path: ['taxIdNumber'], message: vtext('Jenis dan nomor identitas pajak wajib diisi berpasangan', 'Tax ID type and number must be filled in together') });
    }
    if (hasType && hasNum) {
      if ((val.taxIdType === 'NPWP' || val.taxIdType === 'NIK') && !/^\d{16}$/.test(num)) {
        ctx.addIssue({ code: 'custom', path: ['taxIdNumber'], message: vtext(`${val.taxIdType} harus 16 digit angka`, `${val.taxIdType} must be 16 digits`) });
      }
      if (val.taxIdType === 'PASPOR' && !/^[A-Z0-9]{5,20}$/.test(num)) {
        ctx.addIssue({ code: 'custom', path: ['taxIdNumber'], message: vtext('Paspor 5-20 huruf besar/angka', 'Passport must be 5-20 uppercase letters/digits') });
      }
    }
    if (val.isPkp && val.taxIdType !== 'NPWP') {
      ctx.addIssue({ code: 'custom', path: ['taxIdType'], message: vtext('PKP wajib menggunakan NPWP 16 digit', 'PKP must use a 16-digit NPWP') });
    }
    const nitku = (val.nitku ?? '').trim();
    if (nitku && !/^\d{22}$/.test(nitku)) {
      ctx.addIssue({ code: 'custom', path: ['nitku'], message: vtext('NITKU harus 22 digit angka', 'NITKU must be 22 digits') });
    }
  });

export type PartnerBaseValues = z.infer<typeof partnerBaseSchema>;

export function buildPartnerPayload(v: PartnerBaseValues): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    code: v.code.trim().toUpperCase(),
    name: v.name.trim(),
    isPkp: v.isPkp,
    isActive: v.isActive,
    partnerCategoryId: v.partnerCategoryId || null,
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
