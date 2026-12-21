import { toDecimal } from '../../src/common/validation/decimal';
import { pickPriceListItem } from '../../src/modules/master-data/pricing/pick-price';

const items = [
  { minQty: toDecimal('1'), price: 'a' },
  { minQty: toDecimal('48'), price: 'c' },
  { minQty: toDecimal('12'), price: 'b' },
];

describe('pickPriceListItem', () => {
  it('memilih minQty terbesar yang ≤ qty', () => {
    expect(pickPriceListItem(items, toDecimal('20'))?.price).toBe('b');
    expect(pickPriceListItem(items, toDecimal('100'))?.price).toBe('c');
  });

  it('qty tepat sama dengan minQty ikut terpilih', () => {
    expect(pickPriceListItem(items, toDecimal('12'))?.price).toBe('b');
  });

  it('qty di bawah semua minQty → null', () => {
    expect(pickPriceListItem(items, toDecimal('0.5'))).toBeNull();
    expect(pickPriceListItem([], toDecimal('5'))).toBeNull();
  });
});
