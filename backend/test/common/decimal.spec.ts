import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  IsMoney,
  IsPositiveQty,
  IsQty,
  IsUnitPrice,
  roundCost,
  roundMoney,
  roundQty,
  toDecimal,
} from '../../src/common/validation/decimal';

class Probe {
  @IsQty() q?: string;
  @IsPositiveQty() p?: string;
  @IsUnitPrice() u?: string;
  @IsMoney() m?: string;
}

async function errorsOf(input: Partial<Record<keyof Probe, unknown>>): Promise<Record<string, string[]>> {
  const base = { q: '0', p: '1', u: '0', m: '0' };
  const errors = await validate(plainToInstance(Probe, { ...base, ...input }));
  return Object.fromEntries(errors.map((e) => [e.property, Object.values(e.constraints ?? {})]));
}

describe('decimal util', () => {
  it('roundMoney HALF_UP 2 desimal', () => {
    expect(roundMoney(toDecimal('10.005')).toString()).toBe('10.01');
    expect(roundMoney(toDecimal('-10.005')).toString()).toBe('-10.01');
  });

  it('roundCost dan roundQty HALF_UP 4 desimal', () => {
    expect(roundCost(toDecimal('533.33335')).toString()).toBe('533.3334');
    expect(roundQty(toDecimal('1.00004')).toString()).toBe('1');
  });

  it('IsQty menolak >4 desimal, negatif, dan bukan string', async () => {
    expect(Object.keys(await errorsOf({ q: '1.12345' }))).toEqual(['q']);
    expect(Object.keys(await errorsOf({ q: '-1' }))).toEqual(['q']);
    expect(Object.keys(await errorsOf({ q: 5 }))).toEqual(['q']);
    expect(await errorsOf({ q: '0' })).toEqual({});
  });

  it('IsPositiveQty menolak 0', async () => {
    expect((await errorsOf({ p: '0' })).p).toEqual(['p harus lebih dari 0']);
    expect(await errorsOf({ p: '0.0001' })).toEqual({});
  });

  it('IsUnitPrice 4 desimal, IsMoney 2 desimal', async () => {
    expect(Object.keys(await errorsOf({ u: '12.34567', m: '1.234' })).sort()).toEqual(['m', 'u']);
    expect(await errorsOf({ u: '12.3456', m: '1.23' })).toEqual({});
  });
});
