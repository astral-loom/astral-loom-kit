import { Asset, Claimant, Operation, type Transaction } from '@stellar/stellar-sdk';
import { mapStellarError } from '../errors';
import { assertValidAssetCode, assertValidPublicKey } from '../utils/validators';
import type { CommonTxParams } from './helpers';
import { buildOperations, classicAmount, hexId, invalid } from './operation-utils';

export type ClaimPredicateSpec =
  | { type: 'unconditional' }
  | { type: 'beforeAbsTime'; timestamp: number | bigint }
  | { type: 'beforeRelTime'; seconds: number | bigint }
  | { type: 'not'; predicate: ClaimPredicateSpec }
  | { type: 'and'; left: ClaimPredicateSpec; right: ClaimPredicateSpec }
  | { type: 'or'; left: ClaimPredicateSpec; right: ClaimPredicateSpec };

function nonNegative(value: number | bigint, label: string): number | bigint {
  if (typeof value === 'bigint') {
    if (value < 0n) invalid(`${label} must be non-negative.`);
    return value;
  }
  if (!Number.isSafeInteger(value) || value < 0)
    invalid(`${label} must be a non-negative safe integer.`);
  return value;
}

export function compileClaimPredicate(spec: ClaimPredicateSpec): Claimant['predicate'] {
  if (!spec || typeof spec !== 'object') invalid('Claim predicate must be an object.');
  switch (spec.type) {
    case 'unconditional':
      return Claimant.predicateUnconditional();
    case 'beforeAbsTime':
      return Claimant.predicateBeforeAbsoluteTime(
        nonNegative(spec.timestamp, 'timestamp').toString(),
      );
    case 'beforeRelTime':
      return Claimant.predicateBeforeRelativeTime(nonNegative(spec.seconds, 'seconds').toString());
    case 'not':
      return Claimant.predicateNot(compileClaimPredicate(spec.predicate));
    case 'and':
      return Claimant.predicateAnd(
        compileClaimPredicate(spec.left),
        compileClaimPredicate(spec.right),
      );
    case 'or':
      return Claimant.predicateOr(
        compileClaimPredicate(spec.left),
        compileClaimPredicate(spec.right),
      );
    default:
      invalid('Unknown claim predicate type.');
  }
}

export interface ClaimableBalanceClaimant {
  destination: string;
  predicate: ClaimPredicateSpec;
}

export interface BuildCreateClaimableBalanceParams extends CommonTxParams {
  claimants: ClaimableBalanceClaimant[];
  assetCode: string;
  assetIssuer?: string;
  amount: string;
}

function resolveAsset(assetCode: string, assetIssuer?: string): Asset {
  const code = assertValidAssetCode(assetCode, 'assetCode');
  if ((code.toUpperCase() === 'XLM' || code.toLowerCase() === 'native') && !assetIssuer)
    return Asset.native();
  if (!assetIssuer) invalid('assetIssuer is required for non-native assets.');
  return new Asset(code, assertValidPublicKey(assetIssuer, 'assetIssuer'));
}

export function buildCreateClaimableBalance(
  params: BuildCreateClaimableBalanceParams,
): Transaction {
  try {
    if (!Array.isArray(params.claimants) || params.claimants.length === 0)
      invalid('At least one claimant is required.');
    const claimants = params.claimants.map((claimant) => {
      if (!claimant || typeof claimant !== 'object') invalid('Each claimant must be an object.');
      const destination = assertValidPublicKey(claimant.destination, 'claimant.destination');
      return new Claimant(destination, compileClaimPredicate(claimant.predicate));
    });
    const asset = resolveAsset(params.assetCode, params.assetIssuer);
    const amount = classicAmount(params.amount, 'amount');
    return buildOperations(params, [
      Operation.createClaimableBalance({
        asset,
        amount,
        claimants,
        source: params.source,
      }),
    ]);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildClaimClaimableBalanceParams extends CommonTxParams {
  balanceId: string;
}

export function buildClaimClaimableBalance(params: BuildClaimClaimableBalanceParams): Transaction {
  try {
    return buildOperations(params, [
      Operation.claimClaimableBalance({
        balanceId: hexId(params.balanceId, 36, 'balanceId'),
        source: params.source,
      }),
    ]);
  } catch (error) {
    throw mapStellarError(error);
  }
}
