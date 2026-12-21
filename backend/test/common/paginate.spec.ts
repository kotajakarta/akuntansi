import { toPageMeta } from '../../src/common/pagination/paginate';

describe('toPageMeta', () => {
  it('menghitung totalPages', () => {
    expect(toPageMeta(2, 20, 41)).toEqual({ page: 2, limit: 20, total: 41, totalPages: 3 });
  });

  it('total 0 → totalPages 1', () => {
    expect(toPageMeta(1, 20, 0).totalPages).toBe(1);
  });
});
