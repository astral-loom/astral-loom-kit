import {
  Asset,
  LiquidityPoolAsset,
  Operation,
  getLiquidityPoolId,
  type Transaction,
} from '@stellar/stellar-sdk';
import { mapStellarError } from '../errors';
import type { CommonTxParams } from './helpers';
import { buildOperations, classicAmount, invalid } from './operation-utils';

export type AmmPrice = string | { n: number; d: number };

function canonicalAssets(
  assetA: Asset,
  assetB: Asset,
): { first: Asset; second: Asset; reversed: boolean } {
  if (!(assetA instanceof Asset) || !(assetB instanceof Asset))
    invalid('Both assets must be SDK Asset objects.');
  const order = Asset.compare(assetA, assetB);
  if (order === 0) invalid('Liquidity pools require two distinct assets.');
  return order < 0
    ? { first: assetA, second: assetB, reversed: false }
    : { first: assetB, second: assetA, reversed: true };
}

/** Exact positive int32 rational; decimal inputs must be exactly representable on-chain. */
function price(value: AmmPrice): { n: number; d: number } {
  let n: bigint;
  let d: bigint;
  if (typeof value === 'string') {
    if (!/^\d+(?:\.\d+)?$/.test(value) || value.length > 128)
      invalid('Price must be a positive decimal string or rational.');
    const [whole, fraction = ''] = value.split('.');
    n = BigInt(whole + fraction);
    d = 10n ** BigInt(fraction.length);
  } else {
    if (!value || !Number.isSafeInteger(value.n) || !Number.isSafeInteger(value.d))
      invalid('Price numerator and denominator must be integers.');
    n = BigInt(value.n);
    d = BigInt(value.d);
  }
  if (n <= 0n || d <= 0n) invalid('Prices must have positive numerator and denominator.');
  let a = n;
  let b = d;
  while (b !== 0n) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }
  n /= a;
  d /= a;
  if (n > 0x7fffffffn || d > 0x7fffffffn)
    invalid('Price must be exactly representable with positive int32 components.');
  return { n: Number(n), d: Number(d) };
}

/** CAP-38 constant-product pool ID (30 basis-point fee), independent of input order. */
export function deriveLiquidityPoolId(assetA: Asset, assetB: Asset): string {
  try {
    const { first, second } = canonicalAssets(assetA, assetB);
    const pool = new LiquidityPoolAsset(first, second, 30);
    return Array.from(
      getLiquidityPoolId('constant_product', pool.getLiquidityPoolParameters()),
      (byte) => byte.toString(16).padStart(2, '0'),
    ).join('');
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildLiquidityPoolDepositParams extends CommonTxParams {
  assetA: Asset;
  assetB: Asset;
  maxAmountA: string;
  maxAmountB: string;
  /** Bounds for caller assetA / assetB; reciprocated when canonical order is reversed. */
  minPrice: AmmPrice;
  maxPrice: AmmPrice;
}

export function buildLiquidityPoolDeposit(params: BuildLiquidityPoolDepositParams): Transaction {
  try {
    const { reversed } = canonicalAssets(params.assetA, params.assetB);
    const amountA = classicAmount(params.maxAmountA, 'maxAmountA');
    const amountB = classicAmount(params.maxAmountB, 'maxAmountB');
    const min = price(params.minPrice);
    const max = price(params.maxPrice);
    if (BigInt(min.n) * BigInt(max.d) > BigInt(max.n) * BigInt(min.d))
      invalid('minPrice must not exceed maxPrice.');
    return buildOperations(params, [
      Operation.liquidityPoolDeposit({
        liquidityPoolId: deriveLiquidityPoolId(params.assetA, params.assetB),
        maxAmountA: reversed ? amountB : amountA,
        maxAmountB: reversed ? amountA : amountB,
        minPrice: reversed ? { n: max.d, d: max.n } : min,
        maxPrice: reversed ? { n: min.d, d: min.n } : max,
        source: params.source,
      }),
    ]);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildLiquidityPoolWithdrawParams extends CommonTxParams {
  assetA: Asset;
  assetB: Asset;
  amount: string;
  minAmountA: string;
  minAmountB: string;
}

export function buildLiquidityPoolWithdraw(params: BuildLiquidityPoolWithdrawParams): Transaction {
  try {
    const { reversed } = canonicalAssets(params.assetA, params.assetB);
    const amountA = classicAmount(params.minAmountA, 'minAmountA');
    const amountB = classicAmount(params.minAmountB, 'minAmountB');
    return buildOperations(params, [
      Operation.liquidityPoolWithdraw({
        liquidityPoolId: deriveLiquidityPoolId(params.assetA, params.assetB),
        amount: classicAmount(params.amount, 'amount'),
        minAmountA: reversed ? amountB : amountA,
        minAmountB: reversed ? amountA : amountB,
        source: params.source,
      }),
    ]);
  } catch (error) {
    throw mapStellarError(error);
  }
}
