import { describe, it, expect } from 'vitest';
import { mapStellarError, StellarErrorCode, StellarKitError } from './mapper';

const OPERATION_CASES: Array<[string, StellarErrorCode, boolean]> = [
  // DEX / path payment codes
  ['op_over_source_max', StellarErrorCode.OVER_SOURCE_MAX, true],
  ['op_under_dest_min', StellarErrorCode.UNDER_DEST_MIN, true],
  ['op_too_few_offers', StellarErrorCode.TOO_FEW_OFFERS, true],
  ['op_cross_self', StellarErrorCode.CROSS_SELF, false],
  ['op_offer_not_found', StellarErrorCode.OFFER_NOT_FOUND, false],
  // Account / trustline codes
  ['op_already_exists', StellarErrorCode.ALREADY_EXISTS, false],
  ['op_has_sub_entries', StellarErrorCode.HAS_SUB_ENTRIES, false],
  ['op_immutable_set', StellarErrorCode.IMMUTABLE_SET, false],
  ['op_cant_revoke', StellarErrorCode.CANT_REVOKE, false],
  ['op_invalid_limit', StellarErrorCode.INVALID_LIMIT, false],
  // Claimable balance / AMM codes
  ['op_does_not_exist', StellarErrorCode.DOES_NOT_EXIST, false],
  ['op_cannot_claim', StellarErrorCode.CANNOT_CLAIM, false],
  ['op_pool_full', StellarErrorCode.POOL_FULL, false],
  ['op_bad_price', StellarErrorCode.BAD_PRICE, false],
];

const TRANSACTION_CASES: Array<[string, StellarErrorCode, boolean]> = [
  ['tx_too_early', StellarErrorCode.TX_TOO_EARLY, true],
  ['tx_bad_min_seq_age_or_gap', StellarErrorCode.BAD_MIN_SEQ_AGE_OR_GAP, true],
];

function horizonHttpError(transaction: string, operations?: string[]) {
  return {
    response: {
      status: 400,
      data: {
        status: 400,
        title: 'Transaction Failed',
        extras: {
          result_codes: operations ? { transaction, operations } : { transaction },
        },
      },
    },
  };
}

function sdkResultCodesError(transaction: string, operations?: string[]) {
  return {
    message: 'Transaction submission failed',
    getResultCodes: () => (operations ? { transaction, operations } : { transaction }),
  };
}

describe('mapStellarError: expanded Horizon operation result codes', () => {
  it.each(OPERATION_CASES)(
    'maps %s from Horizon HTTP extras.result_codes',
    (opCode, expected, retryable) => {
      const mapped = mapStellarError(horizonHttpError('tx_failed', ['op_success', opCode]));
      expect(mapped).toBeInstanceOf(StellarKitError);
      expect(mapped.code).toBe(expected);
      expect(mapped.isRetryable).toBe(retryable);
      expect(mapped.suggestedAction).toBeTruthy();
      expect(mapped.resultCodes).toEqual({
        transaction: 'tx_failed',
        operations: ['op_success', opCode],
      });
    },
  );

  it.each(OPERATION_CASES)('maps %s from SDK v17 getResultCodes()', (opCode, expected) => {
    const mapped = mapStellarError(sdkResultCodesError('tx_failed', [opCode]));
    expect(mapped.code).toBe(expected);
    expect(mapped.message).not.toBe('Transaction submission failed');
  });

  it.each(OPERATION_CASES)('maps %s identically from both error shapes', (opCode) => {
    const fromHttp = mapStellarError(horizonHttpError('tx_failed', [opCode]));
    const fromSdk = mapStellarError(sdkResultCodesError('tx_failed', [opCode]));
    expect(fromSdk.code).toBe(fromHttp.code);
    expect(fromSdk.message).toBe(fromHttp.message);
    expect(fromSdk.isRetryable).toBe(fromHttp.isRetryable);
  });
});

describe('mapStellarError: expanded Horizon transaction result codes', () => {
  it.each(TRANSACTION_CASES)(
    'maps %s from Horizon HTTP and SDK v17 shapes',
    (txCode, expected, retryable) => {
      const fromHttp = mapStellarError(horizonHttpError(txCode));
      const fromSdk = mapStellarError(sdkResultCodesError(txCode));
      expect(fromHttp.code).toBe(expected);
      expect(fromSdk.code).toBe(expected);
      expect(fromHttp.isRetryable).toBe(retryable);
      expect(fromSdk.message).toBe(fromHttp.message);
    },
  );
});

describe('mapStellarError: result code precedence and compatibility', () => {
  it('keeps existing operation codes ahead of the new ones when both appear', () => {
    const mapped = mapStellarError(
      horizonHttpError('tx_failed', ['op_over_source_max', 'op_underfunded']),
    );
    expect(mapped.code).toBe(StellarErrorCode.INSUFFICIENT_BALANCE);
  });

  it('prefers a specific operation code over a transaction code', () => {
    const mapped = mapStellarError(horizonHttpError('tx_too_early', ['op_cross_self']));
    expect(mapped.code).toBe(StellarErrorCode.CROSS_SELF);
  });

  it('is deterministic regardless of operation order', () => {
    const a = mapStellarError(horizonHttpError('tx_failed', ['op_pool_full', 'op_bad_price']));
    const b = mapStellarError(horizonHttpError('tx_failed', ['op_bad_price', 'op_pool_full']));
    expect(a.code).toBe(b.code);
  });

  it('still falls back for unknown result codes', () => {
    const mapped = mapStellarError(horizonHttpError('tx_failed', ['op_some_future_code']));
    expect(mapped.code).toBe(StellarErrorCode.UNKNOWN_ERROR);
  });

  it('preserves every pre-existing StellarErrorCode value', () => {
    const existing = [
      'INSUFFICIENT_BALANCE',
      'TRUSTLINE_NOT_ESTABLISHED',
      'BAD_AUTH',
      'TRANSACTION_MALFORMED',
      'BAD_SEQUENCE',
      'INSUFFICIENT_FEE',
      'TX_EXPIRED',
      'NO_DESTINATION',
      'LINE_FULL',
      'LOW_RESERVE',
      'NOT_AUTHORIZED',
      'WALLET_NOT_INSTALLED',
      'USER_REJECTED',
      'SIMULATION_FAILED',
      'RESOURCE_EXHAUSTED',
      'RESTORE_REQUIRED',
      'TRANSACTION_TOO_LARGE',
      'FOOTPRINT_LIMIT_EXCEEDED',
      'SIGNING_TIMEOUT',
      'SIGNING_IN_PROGRESS',
      'NETWORK_TIMEOUT',
      'ABORTED',
      'INVALID_INPUT',
      'RATE_LIMITED',
      'NETWORK_UNAVAILABLE',
      'RPC_ERROR',
      'UNKNOWN_ERROR',
    ];
    for (const name of existing) {
      expect((StellarErrorCode as Record<string, string>)[name]).toBe(name);
    }
  });
});
