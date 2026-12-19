import { describe, it, expect } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import {
  REDACTED_SECRET_PLACEHOLDER,
  StellarErrorCode,
  StellarKitError,
  mapStellarError,
  redactStellarSecrets,
} from './mapper';

describe('mapStellarError', () => {
  it('does not automatically retry a cancelled request', () => {
    const error = new StellarKitError(StellarErrorCode.ABORTED, 'Cancelled');
    expect(error.isRetryable).toBe(false);
    expect(error.suggestedAction).toContain('Start a new request');
  });

  it('asks the caller to fix invalid input before retrying', () => {
    const error = new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Invalid timeout');
    expect(error.isRetryable).toBe(false);
    expect(error.suggestedAction).toContain('Correct the input parameters');
  });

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

  it('redacts valid Ed25519 secret seeds while keeping G... and C... addresses intact', () => {
    const kp = Keypair.random();
    const secret = kp.secret();
    const pub = kp.publicKey();
    const contractId = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4';
    const raw = `Failed signing for ${pub} on contract ${contractId} using seed ${secret}`;

    const redacted = redactStellarSecrets(raw);
    expect(redacted).not.toContain(secret);
    expect(redacted).toContain(REDACTED_SECRET_PLACEHOLDER);
    expect(redacted).toContain(pub);
    expect(redacted).toContain(contractId);

    const mapped = mapStellarError(new Error(`RPC rejected key ${secret} for ${pub}`));
    expect(mapped.message).not.toContain(secret);
    expect(mapped.message).toContain(REDACTED_SECRET_PLACEHOLDER);
    expect(mapped.message).toContain(pub);
  });

  it('serializes cleanly via toJSON() and toSafeString() even with circular originalError', () => {
    const kp = Keypair.random();
    const circular: Record<string, unknown> = {
      secretSeed: kp.secret(),
      response: {
        data: {
          extras: {
            result_codes: { transaction: 'tx_bad_seq', operations: ['op_underfunded'] },
          },
        },
      },
    };
    circular.self = circular;

    const err = new StellarKitError(
      StellarErrorCode.BAD_SEQUENCE,
      `Bad sequence for ${kp.publicKey()} with leaked ${kp.secret()}`,
      circular,
    );

    const json = err.toJSON();
    expect(json.name).toBe('StellarKitError');
    expect(json.code).toBe(StellarErrorCode.BAD_SEQUENCE);
    expect(json.isRetryable).toBe(true);
    expect(json.resultCodes).toEqual({
      transaction: 'tx_bad_seq',
      operations: ['op_underfunded'],
    });
    expect(json.suggestedAction).toBeTruthy();
    expect(json.message).not.toContain(kp.secret());
    expect(json.message).toContain(kp.publicKey());
    expect('originalError' in json).toBe(false);

    const stringified = JSON.stringify(err);
    expect(stringified).toBe(err.toSafeString());
    expect(stringified).not.toContain(kp.secret());
    expect(JSON.parse(stringified)).toEqual(json);
  });

  it('safely handles null-prototype, circular, throwing-getter, Symbol, and BigInt inputs', () => {
    const nullProto = Object.assign(Object.create(null), { message: 'Null proto error' });
    expect(mapStellarError(nullProto)).toBeInstanceOf(StellarKitError);
    expect(mapStellarError(nullProto).message).toBe('Null proto error');

    const circular: Record<string, unknown> = {};
    circular.self = circular;
    circular.response = circular;
    const mappedCircular = mapStellarError(circular);
    expect(mappedCircular).toBeInstanceOf(StellarKitError);
    expect(mappedCircular.code).toBe(StellarErrorCode.UNKNOWN_ERROR);
    expect(mappedCircular.message).toBe('An unknown error occurred.');

    const throwingGetter = {
      get message() {
        throw new Error('getter failed');
      },
    };
    const mappedGetter = mapStellarError(throwingGetter);
    expect(mappedGetter).toBeInstanceOf(StellarKitError);
    expect(mappedGetter.message).toBe('An unknown error occurred.');

    expect(mapStellarError(Symbol('sym')).message).toBe('Symbol(sym)');
    expect(mapStellarError(42n).message).toBe('42');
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

  it('maps HTTP 429 rate limits and parses numeric and HTTP-date Retry-After headers', () => {
    const numericRetry = mapStellarError({
      response: {
        status: 429,
        headers: { 'Retry-After': '12' },
      },
    });
    expect(numericRetry.code).toBe(StellarErrorCode.RATE_LIMITED);
    expect(numericRetry.isRetryable).toBe(true);
    expect(numericRetry.retryAfterMs).toBe(12_000);

    const futureDate = new Date(Date.now() + 30_000).toUTCString();
    const headersObj = new Headers({ 'retry-after': futureDate });
    const dateRetry = mapStellarError({
      status: 429,
      headers: headersObj,
    });
    expect(dateRetry.code).toBe(StellarErrorCode.RATE_LIMITED);
    expect(dateRetry.isRetryable).toBe(true);
    expect(dateRetry.retryAfterMs).toBeGreaterThan(20_000);
    expect(dateRetry.retryAfterMs).toBeLessThanOrEqual(31_000);
  });

  it('maps HTTP 504, AbortError, and TimeoutError to NETWORK_TIMEOUT with isRetryable: true', () => {
    const http504 = mapStellarError({ response: { status: 504 } });
    expect(http504.code).toBe(StellarErrorCode.NETWORK_TIMEOUT);
    expect(http504.isRetryable).toBe(true);

    const abortErr = Object.assign(new Error('The operation was aborted'), { name: 'AbortError' });
    const mappedAbort = mapStellarError(abortErr);
    expect(mappedAbort.code).toBe(StellarErrorCode.NETWORK_TIMEOUT);
    expect(mappedAbort.isRetryable).toBe(true);

    const timeoutErr = Object.assign(new Error('Request timed out'), { name: 'TimeoutError' });
    const mappedTimeout = mapStellarError(timeoutErr);
    expect(mappedTimeout.code).toBe(StellarErrorCode.NETWORK_TIMEOUT);
    expect(mappedTimeout.isRetryable).toBe(true);
  });

  it('maps HTTP 502/503 and low-level network errors to NETWORK_UNAVAILABLE with isRetryable: true', () => {
    const http502 = mapStellarError({ response: { status: 502 } });
    expect(http502.code).toBe(StellarErrorCode.NETWORK_UNAVAILABLE);
    expect(http502.isRetryable).toBe(true);

    const http503 = mapStellarError({ status: 503 });
    expect(http503.code).toBe(StellarErrorCode.NETWORK_UNAVAILABLE);
    expect(http503.isRetryable).toBe(true);

    const connRefused = mapStellarError({ code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' });
    expect(connRefused.code).toBe(StellarErrorCode.NETWORK_UNAVAILABLE);
    expect(connRefused.isRetryable).toBe(true);
  });

  it('maps JSON-RPC 2.0 error payloads (-32600..-32603, -32000) to RPC_ERROR', () => {
    const invalidParams = mapStellarError({
      error: { code: -32602, message: 'Invalid params: missing transaction' },
    });
    expect(invalidParams.code).toBe(StellarErrorCode.RPC_ERROR);
    expect(invalidParams.isRetryable).toBe(false);
    expect(invalidParams.message).toContain('-32602');
    expect(invalidParams.message).toContain('Invalid params');

    const internalError = mapStellarError({
      code: -32603,
      message: 'Internal error',
    });
    expect(internalError.code).toBe(StellarErrorCode.RPC_ERROR);
    expect(internalError.isRetryable).toBe(true);
  });
});
