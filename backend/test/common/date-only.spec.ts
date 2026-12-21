import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { IsDateOnly, parseDateOnly, todayIn } from '../../src/common/validation/date-only';

class Probe {
  @IsDateOnly() d?: string;
}

async function invalid(d: unknown): Promise<boolean> {
  return (await validate(plainToInstance(Probe, { d }))).length > 0;
}

describe('date-only util', () => {
  it('IsDateOnly menolak tanggal tidak valid atau format salah', async () => {
    expect(await invalid('2026-02-30')).toBe(true);
    expect(await invalid('2026-1-5')).toBe(true);
    expect(await invalid('2026-12-21T00:00:00Z')).toBe(true);
    expect(await invalid('2024-02-29')).toBe(false);
  });

  it('parseDateOnly menghasilkan UTC tengah malam', () => {
    expect(parseDateOnly('2026-12-21').toISOString()).toBe('2026-12-21T00:00:00.000Z');
  });

  it('todayIn memakai zona perusahaan', () => {
    expect(todayIn('Asia/Jakarta', new Date('2026-12-20T18:30:00Z'))).toBe('2026-12-21');
    expect(todayIn('Asia/Jakarta', new Date('2026-12-20T16:30:00Z'))).toBe('2026-12-20');
  });
});
