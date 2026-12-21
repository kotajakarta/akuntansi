import { formatDocumentNumber, periodOf } from '../../src/core/numbering/period';

describe('periodOf', () => {
  it('31 Jan 2026 23:30 WIB (16:30 UTC) masih 202601', () => {
    expect(periodOf(new Date('2026-01-31T16:30:00Z'), 'Asia/Jakarta')).toBe('202601');
  });

  it('1 Feb 2026 00:10 WIB (31 Jan 17:10 UTC) → 202602', () => {
    expect(periodOf(new Date('2026-01-31T17:10:00Z'), 'Asia/Jakarta')).toBe('202602');
  });

  it('menghormati zona WIT', () => {
    expect(periodOf(new Date('2026-12-31T15:30:00Z'), 'Asia/Jayapura')).toBe('202701');
  });
});

describe('formatDocumentNumber', () => {
  it('pad 4 digit', () => {
    expect(formatDocumentNumber('PO', '202612', 7, 4)).toBe('PO-202612-0007');
  });

  it('angka melebihi padding ditulis utuh', () => {
    expect(formatDocumentNumber('PO', '202612', 12345, 4)).toBe('PO-202612-12345');
  });
});
