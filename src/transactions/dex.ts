import { Asset, Operation, type Transaction } from '@stellar/stellar-sdk';
import { mapStellarError } from '../errors';
import type { CommonTxParams } from './helpers';
import { buildOperations, classicAmount, invalid } from './operation-utils';

export type DexPrice = string | { n: number; d: number };

function distinctAssets(selling: Asset, buying: Asset): void {
  if (!(selling instanceof Asset) || !(buying instanceof Asset))
    invalid('Both selling and buying assets must be SDK Asset objects.');
  if (Asset.compare(selling, buying) === 0) invalid('Selling and buying assets must be different.');
}

function normalizePrice(value: DexPrice): { n: number; d: number } {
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
  if (n <= 0n || d <= 0n) invalid('Price must be positive.');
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
    invalid('Price must be representable with positive int32 components.');
  return { n: Number(n), d: Number(d) };
}

function offerId(value: number | undefined): number {
  if (value === undefined) return 0;
  if (!Number.isSafeInteger(value) || value < 0) invalid('offerId must be a non-negative integer.');
  return value;
}

export interface BuildManageSellOfferParams extends CommonTxParams {
  selling: Asset;
  buying: Asset;
  amount: string;
  price: DexPrice;
  offerId?: number;
}

export function buildManageSellOffer(params: BuildManageSellOfferParams): Transaction {
  try {
    distinctAssets(params.selling, params.buying);
    return buildOperations(params, [
      Operation.manageSellOffer({
        selling: params.selling,
        buying: params.buying,
        amount: classicAmount(params.amount, 'amount', true),
        price: normalizePrice(params.price),
        offerId: offerId(params.offerId),
        source: params.source,
      }),
    ]);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildManageBuyOfferParams extends CommonTxParams {
  selling: Asset;
  buying: Asset;
  buyAmount: string;
  price: DexPrice;
  offerId?: number;
}

export function buildManageBuyOffer(params: BuildManageBuyOfferParams): Transaction {
  try {
    distinctAssets(params.selling, params.buying);
    return buildOperations(params, [
      Operation.manageBuyOffer({
        selling: params.selling,
        buying: params.buying,
        buyAmount: classicAmount(params.buyAmount, 'buyAmount', true),
        price: normalizePrice(params.price),
        offerId: offerId(params.offerId),
        source: params.source,
      }),
    ]);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildPassiveSellOfferParams extends CommonTxParams {
  selling: Asset;
  buying: Asset;
  amount: string;
  price: DexPrice;
}

export function buildPassiveSellOffer(params: BuildPassiveSellOfferParams): Transaction {
  try {
    distinctAssets(params.selling, params.buying);
    return buildOperations(params, [
      Operation.createPassiveSellOffer({
        selling: params.selling,
        buying: params.buying,
        amount: classicAmount(params.amount, 'amount'),
        price: normalizePrice(params.price),
        source: params.source,
      }),
    ]);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildCancelOfferParams extends CommonTxParams {
  selling: Asset;
  buying: Asset;
  offerId: number;
}

export function buildCancelOffer(params: BuildCancelOfferParams): Transaction {
  try {
    distinctAssets(params.selling, params.buying);
    if (!Number.isSafeInteger(params.offerId) || params.offerId <= 0)
      invalid('offerId must be a positive integer.');
    return buildOperations(params, [
      Operation.manageSellOffer({
        selling: params.selling,
        buying: params.buying,
        amount: '0',
        price: { n: 1, d: 1 },
        offerId: params.offerId,
        source: params.source,
      }),
    ]);
  } catch (error) {
    throw mapStellarError(error);
  }
}
