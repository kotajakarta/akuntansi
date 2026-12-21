import { Injectable, InternalServerErrorException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import type { DocumentType } from '../../generated/prisma/enums';
import { formatDocumentNumber, periodOf } from './period';

const DEFAULT_TIMEZONE = 'Asia/Jakarta';

@Injectable()
export class DocumentNumberService {
  /**
   * Nomor dokumen berikutnya, mis. PO-202612-0001. WAJIB dipanggil di dalam
   * transaksi pemilik dokumen: baris sequence terkunci sampai transaksi selesai,
   * sehingga nomor tidak dobel, dan rollback ikut membatalkan kenaikan nomor.
   */
  async next(tx: Prisma.TransactionClient, docType: DocumentType, date: Date): Promise<string> {
    const format = await tx.documentNumberFormat.findUnique({ where: { docType } });
    if (!format) {
      throw new InternalServerErrorException(`Format nomor dokumen ${docType} belum diatur`);
    }
    const setting = await tx.companySetting.findUnique({ where: { id: 1 }, select: { timezone: true } });
    const period = periodOf(date, setting?.timezone ?? DEFAULT_TIMEZONE);

    const rows = await tx.$queryRaw<{ last_number: number }[]>`
      INSERT INTO "document_sequences" ("doc_type", "period", "last_number")
      VALUES (${docType}::"DocumentType", ${period}, 1)
      ON CONFLICT ("doc_type", "period")
      DO UPDATE SET "last_number" = "document_sequences"."last_number" + 1
      RETURNING "last_number"`;
    const sequence = rows[0]?.last_number;
    if (sequence === undefined) {
      throw new InternalServerErrorException('Gagal mengambil nomor dokumen');
    }
    return formatDocumentNumber(format.prefix, period, sequence, format.padding);
  }
}
