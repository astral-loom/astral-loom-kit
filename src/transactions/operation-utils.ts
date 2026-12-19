import {
  Account,
  Asset,
  BASE_FEE,
  TransactionBuilder,
  type Transaction,
  type xdr,
} from '@stellar/stellar-sdk';
import { getNetwork } from '../network';
import { StellarErrorCode, StellarKitError } from '../errors';
import { assertValidPublicKey } from '../utils/validators';
import { xlmToStroops } from '../utils/amounts';
import { applyPreconditions, MAX_OPERATIONS_PER_TX, type CommonTxParams } from './helpers';

export function invalid(message: string): never {
  throw new StellarKitError(StellarErrorCode.INVALID_INPUT, message);
}

export function classicAmount(value: string, label: string, allowZero = false): string {
  if (typeof value !== 'string' || !/^\d+(?:\.\d{1,7})?$/.test(value.trim()))
    invalid(`${label} must be a decimal string with at most seven fractional digits.`);
  const units = xlmToStroops(value);
  if (units < 0n || (!allowZero && units === 0n)) invalid(`${label} must be positive.`);
  return value.trim();
}

export function creditAsset(asset: Asset): Asset {
  if (!(asset instanceof Asset) || asset.isNative())
    invalid('A non-native asset with an issuer is required.');
  assertValidPublicKey(asset.getIssuer(), 'asset issuer');
  return asset;
}

export function hexId(value: string, bytes: number, label: string): string {
  if (typeof value !== 'string' || !new RegExp(`^[a-fA-F0-9]{${bytes * 2}}$`).test(value))
    invalid(`${label} must be exactly ${bytes * 2} hexadecimal characters.`);
  return value.toLowerCase();
}

export function claimableBalanceId(value: string): string {
  const id = hexId(value, 36, 'balanceId');
  if (!id.startsWith('00000000'))
    invalid('balanceId must encode a version-zero claimable balance.');
  return id;
}

/** Internal common envelope construction; public builders map SDK failures at their boundary. */
export function buildOperations(
  params: CommonTxParams,
  operations: readonly xdr.Operation[],
): Transaction {
  const source = assertValidPublicKey(params.source, 'source');
  if (
    typeof params.sourceSequence !== 'string' ||
    !/^\d+$/.test(params.sourceSequence) ||
    BigInt(params.sourceSequence) >= (1n << 63n) - 1n
  )
    invalid('sourceSequence must be a non-negative int64 string with room for the next sequence.');
  if (operations.length === 0 || operations.length > MAX_OPERATIONS_PER_TX)
    invalid('A transaction must contain from 1 to 100 operations.');
  const fee = params.fee ?? BASE_FEE;
  if (
    typeof fee !== 'string' ||
    !/^\d+$/.test(fee) ||
    BigInt(fee) === 0n ||
    BigInt(fee) * BigInt(operations.length) > 0xffffffffn
  )
    invalid('fee must be a positive integer string whose total fits uint32.');
  if (params.timeout !== undefined && (!Number.isSafeInteger(params.timeout) || params.timeout < 0))
    invalid('timeout must be a non-negative safe integer.');
  const builder = new TransactionBuilder(new Account(source, params.sourceSequence), {
    fee,
    networkPassphrase: getNetwork(params.network).networkPassphrase,
  });
  for (const operation of operations) builder.addOperation(operation);
  if (params.memo) builder.addMemo(params.memo);
  return applyPreconditions(builder, params.preconditions, params.timeout).build();
}
