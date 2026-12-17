import { describe, it, expect } from 'vitest';
import { mapStellarError, StellarErrorCode, StellarKitError } from './mapper';

describe('mapStellarError', () => {
  it('returns a StellarKitError instance that extends Error', () => {
    const mapped = mapStellarError(new Error('Something went wrong'));
    expect(mapped).toBeInstanceOf(Error);
    expect(mapped).toBeInstanceOf(StellarKitError);
    expect(mapped.name).toBe('StellarKitError');
    expect(mapped.code).toBe(StellarErrorCode.UNKNOWN_ERROR);
    expect(mapped.message).toBe('Something went wrong');
  });

  it('is idempotent and does not double-wrap StellarKitError', () => {
    const first = mapStellarError(new Error('User denied access'));
    const second = mapStellarError(first);
    expect(second).toBe(first);
  });

  it('handles null, undefined, and string inputs cleanly', () => {
    expect(mapStellarError(null).code).toBe(StellarErrorCode.UNKNOWN_ERROR);
    expect(mapStellarError(undefined).message).toBe('An unknown error occurred.');

    const fromStr = mapStellarError('Freighter is not installed');
    expect(fromStr.code).toBe(StellarErrorCode.WALLET_NOT_INSTALLED);
    expect(fromStr.message).toBe('Freighter is not installed');
  });

  it('maps Horizon op_underfunded and op_no_trust codes', () => {
    const underfunded = mapStellarError({
      response: {
        data: {
          extras: {
            result_codes: { transaction: 'tx_failed', operations: ['op_underfunded'] },
          },
        },
      },
    });
    expect(underfunded.code).toBe(StellarErrorCode.INSUFFICIENT_BALANCE);

    const noTrust = mapStellarError({
      response: {
        data: {
          extras: {
            result_codes: { transaction: 'tx_failed', operations: ['op_no_trust'] },
          },
        },
      },
    });
    expect(noTrust.code).toBe(StellarErrorCode.TRUSTLINE_NOT_ESTABLISHED);
  });

  it('maps additional Horizon operation and transaction codes', () => {
    const cases: Array<[Record<string, unknown>, StellarErrorCode]> = [
      [{ transaction: 'tx_bad_seq' }, StellarErrorCode.BAD_SEQUENCE],
      [{ transaction: 'tx_bad_auth' }, StellarErrorCode.BAD_AUTH],
      [{ transaction: 'tx_insufficient_fee' }, StellarErrorCode.INSUFFICIENT_FEE],
      [{ transaction: 'tx_too_late' }, StellarErrorCode.TX_EXPIRED],
      [
        { transaction: 'tx_failed', operations: ['op_no_destination'] },
        StellarErrorCode.NO_DESTINATION,
      ],
      [{ transaction: 'tx_failed', operations: ['op_line_full'] }, StellarErrorCode.LINE_FULL],
      [{ transaction: 'tx_failed', operations: ['op_low_reserve'] }, StellarErrorCode.LOW_RESERVE],
      [
        { transaction: 'tx_failed', operations: ['op_not_authorized'] },
        StellarErrorCode.NOT_AUTHORIZED,
      ],
    ];

    for (const [result_codes, expectedCode] of cases) {
      const mapped = mapStellarError({ response: { data: { extras: { result_codes } } } });
      expect(mapped.code).toBe(expectedCode);
    }
  });

  it('maps Stellar SDK v17 getResultCodes() errors', () => {
    const sdkError = {
      message: 'Transaction failed',
      getResultCodes: () => ({ transaction: 'tx_bad_seq', operations: [] }),
    };
    const mapped = mapStellarError(sdkError);
    expect(mapped.code).toBe(StellarErrorCode.BAD_SEQUENCE);
  });

  it('maps Transaction Malformed Horizon 400 responses', () => {
    const mapped = mapStellarError({
      response: { data: { status: 400, title: 'Transaction Malformed' } },
    });
    expect(mapped.code).toBe(StellarErrorCode.TRANSACTION_MALFORMED);
  });

  it('detects Soroban RPC SimulateTransactionRestoreResponse via restorePreamble object', () => {
    const restoreResp = {
      id: '1',
      latestLedger: 12345,
      minResourceFee: '1000',
      restorePreamble: { minResourceFee: '500', transactionData: {} },
    };
    const mapped = mapStellarError(restoreResp);
    expect(mapped.code).toBe(StellarErrorCode.RESTORE_REQUIRED);
  });

  it('maps Soroban simulation errors and resource exhaustion', () => {
    const hostErr = mapStellarError({
      latestLedger: 100,
      error: 'HostError: Error(Contract, #1)',
    });
    expect(hostErr.code).toBe(StellarErrorCode.SIMULATION_FAILED);
    expect(hostErr.message).toContain('HostError');

    const budgetErr = mapStellarError({
      simulation: { error: 'CPU limit exceeded during contract execution' },
    });
    expect(budgetErr.code).toBe(StellarErrorCode.RESOURCE_EXHAUSTED);
  });

  it('does NOT misclassify generic wallet or session errors as Soroban errors', () => {
    const walletDenied = mapStellarError({ error: 'User denied access' });
    expect(walletDenied.code).toBe(StellarErrorCode.USER_REJECTED);
    expect(walletDenied.message).toBe('User denied access');

    const sessionExpired = mapStellarError(new Error('Session expired'));
    expect(sessionExpired.code).toBe(StellarErrorCode.UNKNOWN_ERROR);
    expect(sessionExpired.message).toBe('Session expired');

    const rejectedSig = mapStellarError(new Error('User rejected signature request'));
    expect(rejectedSig.code).toBe(StellarErrorCode.USER_REJECTED);
  });

  it('populates isRetryable, suggestedAction, and preserves Horizon resultCodes', () => {
    const badSeq = mapStellarError({
      response: {
        data: {
          extras: { result_codes: { transaction: 'tx_bad_seq' } },
        },
      },
    });
    expect(badSeq.isRetryable).toBe(true);
    expect(badSeq.resultCodes).toEqual({ transaction: 'tx_bad_seq' });
    expect(badSeq.suggestedAction).toBeTruthy();

    const badAuth = mapStellarError({
      response: {
        data: {
          extras: { result_codes: { transaction: 'tx_bad_auth' } },
        },
      },
    });
    expect(badAuth.isRetryable).toBe(false);
    expect(badAuth.resultCodes).toEqual({ transaction: 'tx_bad_auth' });
    expect(badAuth.suggestedAction).toBeTruthy();

    const userRejected = mapStellarError(new Error('User rejected request'));
    expect(userRejected.isRetryable).toBe(false);
    expect(userRejected.suggestedAction).toBeTruthy();
  });

  it('marks HTTP 429 rate-limit errors as retryable and parses Retry-After header', () => {
    const rateLimited = mapStellarError({
      response: {
        status: 429,
        headers: { 'retry-after': '15' },
        data: { status: 429, detail: 'Too many requests' },
      },
    });
    expect(rateLimited.isRetryable).toBe(true);
    expect(rateLimited.retryAfterMs).toBe(15000);
    expect(rateLimited.suggestedAction).toBeTruthy();
  });

  it('maintains StellarKitError constructor backward compatibility and supports meta overrides', () => {
    const legacy = new StellarKitError(StellarErrorCode.INSUFFICIENT_FEE, 'Fee too low', 'orig');
    expect(legacy.isRetryable).toBe(true);
    expect(legacy.suggestedAction).toBeTruthy();
    expect(legacy.originalError).toBe('orig');

    const withMeta = new StellarKitError(StellarErrorCode.UNKNOWN_ERROR, 'Transient', null, {
      isRetryable: true,
      retryAfterMs: 3000,
      suggestedAction: 'Custom retry advice',
    });
    expect(withMeta.isRetryable).toBe(true);
    expect(withMeta.retryAfterMs).toBe(3000);
    expect(withMeta.suggestedAction).toBe('Custom retry advice');
  });
});
