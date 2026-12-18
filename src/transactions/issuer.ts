import { Asset, Operation, type Transaction } from '@stellar/stellar-sdk';
import { mapStellarError } from '../errors';
import { assertValidPublicKey } from '../utils/validators';
import type { CommonTxParams } from './helpers';
import {
  buildOperations,
  claimableBalanceId,
  classicAmount,
  creditAsset,
  invalid,
} from './operation-utils';

export interface BuildClawbackParams extends CommonTxParams {
  asset: Asset;
  from: string;
  amount: string;
}

export function buildClawback(params: BuildClawbackParams): Transaction {
  try {
    return buildOperations(params, [
      Operation.clawback({
        asset: creditAsset(params.asset),
        from: assertValidPublicKey(params.from, 'from'),
        amount: classicAmount(params.amount, 'amount'),
        source: params.source,
      }),
    ]);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface BuildClawbackClaimableBalanceParams extends CommonTxParams {
  balanceId: string;
}

export function buildClawbackClaimableBalance(
  params: BuildClawbackClaimableBalanceParams,
): Transaction {
  try {
    return buildOperations(params, [
      Operation.clawbackClaimableBalance({
        balanceId: claimableBalanceId(params.balanceId),
        source: params.source,
      }),
    ]);
  } catch (error) {
    throw mapStellarError(error);
  }
}

export type TrustLineFlag = 'authorized' | 'authorizedToMaintainLiabilities' | 'clawbackEnabled';
export type TrustLineFlagSelection = Partial<Record<TrustLineFlag, boolean>>;
export interface BuildSetTrustLineFlagsParams extends CommonTxParams {
  asset: Asset;
  trustor: string;
  set?: TrustLineFlagSelection;
  clear?: TrustLineFlagSelection;
}

export function buildSetTrustLineFlags(params: BuildSetTrustLineFlagsParams): Transaction {
  try {
    const keys: TrustLineFlag[] = [
      'authorized',
      'authorizedToMaintainLiabilities',
      'clawbackEnabled',
    ];
    const flags: TrustLineFlagSelection = {};
    for (const selection of [params.set, params.clear]) {
      if (
        selection !== undefined &&
        (!selection ||
          typeof selection !== 'object' ||
          Object.entries(selection).some(
            ([key, value]) => !keys.includes(key as TrustLineFlag) || typeof value !== 'boolean',
          ))
      )
        invalid('Trustline flags must be known boolean fields.');
    }
    for (const key of keys) {
      if (params.set?.[key] === true && params.clear?.[key] === true)
        invalid(`Cannot both set and clear ${key}.`);
      if (params.set?.[key] === true) flags[key] = true;
      if (params.clear?.[key] === true) flags[key] = false;
    }
    if (Object.keys(flags).length === 0)
      invalid('Select at least one trustline flag to set or clear.');
    if (flags.clawbackEnabled === true)
      invalid('clawbackEnabled can only be cleared on a trustline.');
    if (flags.authorized === true && flags.authorizedToMaintainLiabilities === true)
      invalid('Full authorization and maintain-liabilities authorization cannot both be set.');
    return buildOperations(params, [
      Operation.setTrustLineFlags({
        asset: creditAsset(params.asset),
        trustor: assertValidPublicKey(params.trustor, 'trustor'),
        flags,
        source: params.source,
      }),
    ]);
  } catch (error) {
    throw mapStellarError(error);
  }
}
