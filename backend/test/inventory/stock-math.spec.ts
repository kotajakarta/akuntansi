import { UnprocessableEntityException } from '@nestjs/common';
import { toDecimal } from '../../src/common/validation/decimal';
import { InsufficientStockException } from '../../src/modules/inventory/engine/insufficient-stock.exception';
import { applyOperation, nextAverageCost, type StockOperation } from '../../src/modules/inventory/engine/stock-math';

const d = toDecimal;
const base = { productId: 'p', warehouseId: 'w' };
const state = (onHand: string, reserved: string) => ({ onHand: d(onHand), reserved: d(reserved) });
const run = (s: ReturnType<typeof state>, op: StockOperation) => {
  const r = applyOperation(s, op);
  return { onHand: r.onHand.toString(), reserved: r.reserved.toString(), qtyChange: r.qtyChange.toString() };
};

describe('nextAverageCost', () => {
  it.each([
    ['0', '0', '10', '1000', '1000'],
    ['10', '1000', '10', '2000', '1500'],
    ['3', '1000', '1', '1001', '1000.25'],
    ['3', '1000', '7', '333.3333', '533.3333'],
  ])('(%s @ %s) + (%s @ %s) → %s', (totalQty, avg, inQty, inCost, expected) => {
    expect(nextAverageCost(d(totalQty), d(avg), d(inQty), d(inCost)).toString()).toBe(expected);
  });
});

describe('applyOperation', () => {
  it('IN dan TRANSFER_IN menambah onHand', () => {
    expect(run(state('2', '1'), { kind: 'IN', ...base, qty: d('3'), unitCost: d('10') })).toEqual({ onHand: '5', reserved: '1', qtyChange: '3' });
    expect(run(state('2', '1'), { kind: 'TRANSFER_IN', ...base, qty: d('3') })).toEqual({ onHand: '5', reserved: '1', qtyChange: '3' });
  });

  it('OUT melebihi available (onHand 10, reserved 8, q 3) → InsufficientStock', () => {
    expect(() => applyOperation(state('10', '8'), { kind: 'OUT', ...base, qty: d('3') })).toThrow(InsufficientStockException);
    expect(() => applyOperation(state('10', '8'), { kind: 'TRANSFER_OUT', ...base, qty: d('3') })).toThrow(InsufficientStockException);
  });

  it('OUT fromReserved (10/8, q 8) → onHand 2, reserved 0', () => {
    expect(run(state('10', '8'), { kind: 'OUT', ...base, qty: d('8'), fromReserved: true })).toEqual({ onHand: '2', reserved: '0', qtyChange: '-8' });
    expect(() => applyOperation(state('10', '8'), { kind: 'OUT', ...base, qty: d('9'), fromReserved: true })).toThrow(InsufficientStockException);
  });

  it('RESERVE dibatasi available; RELEASE dibatasi reserved', () => {
    expect(run(state('10', '8'), { kind: 'RESERVE', ...base, qty: d('2') })).toEqual({ onHand: '10', reserved: '10', qtyChange: '2' });
    expect(() => applyOperation(state('10', '8'), { kind: 'RESERVE', ...base, qty: d('3') })).toThrow(InsufficientStockException);
    expect(run(state('10', '8'), { kind: 'RELEASE', ...base, qty: d('8') })).toEqual({ onHand: '10', reserved: '0', qtyChange: '-8' });
    expect(() => applyOperation(state('10', '8'), { kind: 'RELEASE', ...base, qty: d('9') })).toThrow(InsufficientStockException);
  });

  it('COUNT: selisih bertanda; di bawah reserved → 422; sama → qtyChange 0', () => {
    expect(run(state('10', '2'), { kind: 'COUNT', ...base, countedQty: d('7'), unitCost: d('1') })).toEqual({ onHand: '7', reserved: '2', qtyChange: '-3' });
    expect(run(state('10', '2'), { kind: 'COUNT', ...base, countedQty: d('12.5'), unitCost: d('1') }).qtyChange).toBe('2.5');
    expect(run(state('10', '2'), { kind: 'COUNT', ...base, countedQty: d('10'), unitCost: d('1') }).qtyChange).toBe('0');
    const below = (): unknown => applyOperation(state('10', '6'), { kind: 'COUNT', ...base, countedQty: d('5'), unitCost: d('1') });
    expect(below).toThrow(UnprocessableEntityException);
    expect(below).toThrow('Hitungan fisik di bawah stok yang dicadangkan');
  });

  it('qty 0 atau negatif → 422', () => {
    expect(() => applyOperation(state('10', '0'), { kind: 'OUT', ...base, qty: d('0') })).toThrow('Kuantitas harus lebih dari 0');
    expect(() => applyOperation(state('10', '0'), { kind: 'IN', ...base, qty: d('-1'), unitCost: d('1') })).toThrow(UnprocessableEntityException);
  });
});
