import { UnprocessableEntityException } from '@nestjs/common';
import { roundCost } from '../../../common/validation/decimal';
import { Prisma } from '../../../generated/prisma/client';
import { InsufficientStockException } from './insufficient-stock.exception';

type Target = { productId: string; warehouseId: string };

export type StockOperation =
  | (Target & { kind: 'IN'; qty: Prisma.Decimal; unitCost: Prisma.Decimal })
  | (Target & { kind: 'OUT'; qty: Prisma.Decimal; fromReserved?: boolean })
  | (Target & { kind: 'COUNT'; countedQty: Prisma.Decimal; unitCost: Prisma.Decimal })
  | (Target & { kind: 'TRANSFER_OUT' | 'TRANSFER_IN' | 'RESERVE' | 'RELEASE'; qty: Prisma.Decimal });

export type BalanceState = { onHand: Prisma.Decimal; reserved: Prisma.Decimal };

export type OperationResult = BalanceState & {
  /** IN/OUT/TRANSFER/COUNT: perubahan onHand. RESERVE/RELEASE: perubahan reserved. */
  qtyChange: Prisma.Decimal;
};

const ZERO = new Prisma.Decimal(0);

/** Moving average: (qtyLama × avgLama + qtyMasuk × hargaMasuk) / (qtyLama + qtyMasuk), 4 desimal. */
export function nextAverageCost(
  totalQty: Prisma.Decimal,
  avgCost: Prisma.Decimal,
  inQty: Prisma.Decimal,
  inUnitCost: Prisma.Decimal,
): Prisma.Decimal {
  const existing = totalQty.gt(0) ? totalQty : ZERO;
  const newQty = existing.add(inQty);
  if (newQty.lte(0)) return roundCost(inUnitCost);
  return roundCost(existing.mul(avgCost).add(inQty.mul(inUnitCost)).div(newQty));
}

function requirePositive(qty: Prisma.Decimal): void {
  if (qty.lte(0)) throw new UnprocessableEntityException('Kuantitas harus lebih dari 0');
}

function requireAtLeast(available: Prisma.Decimal, requested: Prisma.Decimal): void {
  if (available.lt(requested)) throw new InsufficientStockException({ available, requested });
}

/** Transisi saldo murni (tanpa DB). Melempar bila stok/reserved tidak cukup. */
export function applyOperation(state: BalanceState, op: StockOperation): OperationResult {
  const { onHand, reserved } = state;
  const available = onHand.sub(reserved);
  switch (op.kind) {
    case 'IN':
    case 'TRANSFER_IN':
      requirePositive(op.qty);
      return { onHand: onHand.add(op.qty), reserved, qtyChange: op.qty };
    case 'OUT':
      requirePositive(op.qty);
      if (op.fromReserved) {
        requireAtLeast(reserved, op.qty);
        return { onHand: onHand.sub(op.qty), reserved: reserved.sub(op.qty), qtyChange: op.qty.neg() };
      }
      requireAtLeast(available, op.qty);
      return { onHand: onHand.sub(op.qty), reserved, qtyChange: op.qty.neg() };
    case 'TRANSFER_OUT':
      requirePositive(op.qty);
      requireAtLeast(available, op.qty);
      return { onHand: onHand.sub(op.qty), reserved, qtyChange: op.qty.neg() };
    case 'RESERVE':
      requirePositive(op.qty);
      requireAtLeast(available, op.qty);
      return { onHand, reserved: reserved.add(op.qty), qtyChange: op.qty };
    case 'RELEASE':
      requirePositive(op.qty);
      requireAtLeast(reserved, op.qty);
      return { onHand, reserved: reserved.sub(op.qty), qtyChange: op.qty.neg() };
    case 'COUNT':
      if (op.countedQty.lt(0)) throw new UnprocessableEntityException('Hitungan fisik tidak boleh negatif');
      if (op.countedQty.lt(reserved)) {
        throw new UnprocessableEntityException('Hitungan fisik di bawah stok yang dicadangkan');
      }
      return { onHand: op.countedQty, reserved, qtyChange: op.countedQty.sub(onHand) };
  }
}
