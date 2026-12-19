import { describe, it, expect } from 'vitest';
import { mapStellarError, parseRetryAfterMs, StellarErrorCode, StellarKitError } from './mapper';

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
  it('maps remaining transaction and operation result codes', () => {
    const cases: Array<[Record<string, unknown>, StellarErrorCode]> = [
      [{ transaction: 'tx_insufficient_balance' }, StellarErrorCode.INSUFFICIENT_BALANCE],
      [{ transaction: 'tx_no_source_account' }, StellarErrorCode.NO_DESTINATION],
      [{ transaction: 'tx_bad_auth_extra' }, StellarErrorCode.BAD_AUTH],
      [
        { transaction: 'tx_failed', operations: ['op_src_no_trust'] },
        StellarErrorCode.TRUSTLINE_NOT_ESTABLISHED,
      ],
      [
        { transaction: 'tx_failed', operations: ['op_src_not_authorized'] },
        StellarErrorCode.NOT_AUTHORIZED,
      ],
    ];

    for (const [result_codes, expectedCode] of cases) {
      const mapped = mapStellarError({ response: { data: { extras: { result_codes } } } });
      expect(mapped.code).toBe(expectedCode);
    }
  });

  it('falls through when result codes are unknown or absent', () => {
    const unknownCode = mapStellarError({
      message: 'Transaction failed for another reason',
      getResultCodes: () => ({ transaction: 'tx_unknown' }),
    });
    expect(unknownCode.code).toBe(StellarErrorCode.UNKNOWN_ERROR);
    expect(unknownCode.message).toBe('Transaction failed for another reason');

    const noCodes = mapStellarError({
      message: 'Something went wrong',
      getResultCodes: () => undefined,
    });
    expect(noCodes.code).toBe(StellarErrorCode.UNKNOWN_ERROR);
    expect(noCodes.message).toBe('Something went wrong');
  });

  it('maps restore-related Soroban simulation errors from nested and flat payloads', () => {
    expect(mapStellarError({ simulation: { error: 'restorePreamble required' } }).code).toBe(
      StellarErrorCode.RESTORE_REQUIRED,
    );
    expect(mapStellarError({ result: { error: 'archived entry found' } }).code).toBe(
      StellarErrorCode.RESTORE_REQUIRED,
    );
    expect(mapStellarError({ error: 'contract expired ledger' }).code).toBe(
      StellarErrorCode.RESTORE_REQUIRED,
    );
    expect(
      mapStellarError({ simulation: { restorePreamble: { minResourceFee: '10' } } }).code,
    ).toBe(StellarErrorCode.RESTORE_REQUIRED);
    expect(mapStellarError({ error: 'lexical restore required' }).code).toBe(
      StellarErrorCode.RESTORE_REQUIRED,
    );
  });

  it('maps resource and generic Soroban simulation failures', () => {
    expect(
      mapStellarError({ minResourceFee: '100', error: 'instructions exceeded budget' }).code,
    ).toBe(StellarErrorCode.RESOURCE_EXHAUSTED);

    for (const error of [
      'resource issue',
      'budget issue',
      'cpu limit reached',
      'memory limit reached',
      'instructions exceeded',
    ]) {
      expect(mapStellarError({ events: [], error: `Soroban ${error}` }).code).toBe(
        StellarErrorCode.RESOURCE_EXHAUSTED,
      );
    }

    const generic = mapStellarError({ events: [], error: 'Soroban host trap' });
    expect(generic.code).toBe(StellarErrorCode.SIMULATION_FAILED);
    expect(generic.message).toContain('Soroban simulation failed');

    for (const error of [
      'unexpected hosterror',
      'unexpected soroban failure',
      'unexpected contract failure',
      'footprint issue',
      'scval decode issue',
      'wasm issue',
    ]) {
      const mapped = mapStellarError({ error });
      expect(mapped.code).toBe(StellarErrorCode.SIMULATION_FAILED);
      expect(mapped.message).toContain('Soroban simulation failed');
    }

    expect(mapStellarError({ simulation: { error: 'wasm trap' } }).code).toBe(
      StellarErrorCode.SIMULATION_FAILED,
    );
    expect(mapStellarError({ error: 'unexpected soroban' }).code).toBe(
      StellarErrorCode.SIMULATION_FAILED,
    );
  });

  it('maps message fallback patterns for wallet, restore, resource, balance, and tx errors', () => {
    const cases: Array<[string, StellarErrorCode]> = [
      ['Extension is not installed', StellarErrorCode.WALLET_NOT_INSTALLED],
      ['Request not available', StellarErrorCode.WALLET_NOT_INSTALLED],
      ['Rejected by the user', StellarErrorCode.USER_REJECTED],
      ['Declined to sign', StellarErrorCode.USER_REJECTED],
      ['restorePreamble is required', StellarErrorCode.RESTORE_REQUIRED],
      ['Soroban restore required', StellarErrorCode.RESTORE_REQUIRED],
      ['Contract restore required', StellarErrorCode.RESTORE_REQUIRED],
      ['Resource limit reached', StellarErrorCode.RESOURCE_EXHAUSTED],
      ['Budget exceeded', StellarErrorCode.RESOURCE_EXHAUSTED],
      ['Exceeded compute allowance', StellarErrorCode.RESOURCE_EXHAUSTED],
      ['Simulation failed', StellarErrorCode.SIMULATION_FAILED],
      ['HostError occurred', StellarErrorCode.SIMULATION_FAILED],
      ['Contract error occurred', StellarErrorCode.SIMULATION_FAILED],
      ['Insufficient balance for payment', StellarErrorCode.INSUFFICIENT_BALANCE],
      ['Account underfunded', StellarErrorCode.INSUFFICIENT_BALANCE],
      ['No trust for asset', StellarErrorCode.TRUSTLINE_NOT_ESTABLISHED],
      ['Trustline not established', StellarErrorCode.TRUSTLINE_NOT_ESTABLISHED],
      ['Bad auth signature', StellarErrorCode.BAD_AUTH],
      ['tx_bad_auth detected', StellarErrorCode.BAD_AUTH],
      ['Bad sequence number', StellarErrorCode.BAD_SEQUENCE],
      ['tx_bad_seq received', StellarErrorCode.BAD_SEQUENCE],
      ['Transaction timebound expired', StellarErrorCode.TX_EXPIRED],
    ];

    for (const [message, code] of cases) {
      expect(mapStellarError(message).code).toBe(code);
      expect(mapStellarError(new Error(message)).code).toBe(code);
    }
  });

  it('handles primitive inputs, whitespace strings, and empty unknown objects', () => {
    const fromNumber = mapStellarError(42);
    expect(fromNumber.code).toBe(StellarErrorCode.UNKNOWN_ERROR);
    expect(fromNumber.message).toBe('42');

    const fromBoolean = mapStellarError(false);
    expect(fromBoolean.code).toBe(StellarErrorCode.UNKNOWN_ERROR);
    expect(fromBoolean.message).toBe('false');

    const fromWhitespace = mapStellarError('   ');
    expect(fromWhitespace.code).toBe(StellarErrorCode.UNKNOWN_ERROR);
    expect(fromWhitespace.message).toBe('An unknown error occurred.');

    const emptyObject = mapStellarError({});
    expect(emptyObject.code).toBe(StellarErrorCode.UNKNOWN_ERROR);
    expect(emptyObject.message).toBe('An unknown error occurred.');

    const nonStringError = mapStellarError({ error: 42 });
    expect(nonStringError.code).toBe(StellarErrorCode.UNKNOWN_ERROR);
    expect(nonStringError.message).toBe('An unknown error occurred.');
  });

  it('maps Horizon error details through the message fallback', () => {
    const mapped = mapStellarError({
      response: { data: { detail: 'User rejected the request' } },
    });
    expect(mapped.code).toBe(StellarErrorCode.USER_REJECTED);

    const unknownDetail = mapStellarError({
      response: { data: { detail: '' } },
    });
    expect(unknownDetail.code).toBe(StellarErrorCode.UNKNOWN_ERROR);
    expect(unknownDetail.message).toBe('An unknown error occurred.');

    const emptyMessage = mapStellarError({ message: '', error: 'Insufficient balance' });
    expect(emptyMessage.code).toBe(StellarErrorCode.INSUFFICIENT_BALANCE);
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

  it('parses Retry-After values across numeric, string, date, and invalid forms', () => {
    expect(parseRetryAfterMs(null)).toBeUndefined();
    expect(parseRetryAfterMs(undefined)).toBeUndefined();
    expect(parseRetryAfterMs(-1)).toBeUndefined();
    expect(parseRetryAfterMs(Number.NaN)).toBeUndefined();
    expect(parseRetryAfterMs(Number.POSITIVE_INFINITY)).toBeUndefined();
    expect(parseRetryAfterMs(1.5)).toBe(1500);
    expect(parseRetryAfterMs('')).toBeUndefined();
    expect(parseRetryAfterMs('   ')).toBeUndefined();
    expect(parseRetryAfterMs('0')).toBe(0);
    expect(parseRetryAfterMs('2.5')).toBe(2500);
    expect(parseRetryAfterMs('9'.repeat(400))).toBeUndefined();
    expect(parseRetryAfterMs('not-a-date')).toBeUndefined();
    expect(parseRetryAfterMs(new Date(Date.now() - 10_000).toUTCString())).toBe(0);
  });

  it('extracts Retry-After headers from getters, numbers, arrays, and ignores invalid values', () => {
    const numeric = mapStellarError({
      response: { status: 429, headers: { 'Retry-After': 15 } },
    });
    expect(numeric.retryAfterMs).toBe(15000);

    const arrayValue = mapStellarError({
      response: { status: 429, headers: { 'retry-after': ['20'] } },
    });
    expect(arrayValue.retryAfterMs).toBe(20000);

    const getter = mapStellarError({
      response: { status: 429, headers: { get: () => ' 5 ' } },
    });
    expect(getter.retryAfterMs).toBe(5000);

    const getterBlank = mapStellarError({
      response: { status: 429, headers: { get: () => '   ' } },
    });
    expect(getterBlank.retryAfterMs).toBeUndefined();

    const getterNonString = mapStellarError({
      response: { status: 429, headers: { get: () => 42 } },
    });
    expect(getterNonString.retryAfterMs).toBeUndefined();

    const invalidHeaderBags: Record<string, unknown>[] = [
      { ignored: 'x', 'Retry-After': '7' },
      { 'retry-after': Number.NaN },
      { 'retry-after': [42] },
      { 'retry-after': '   ' },
      { 'Retry-After': { nested: true } },
    ];
    for (const headers of invalidHeaderBags) {
      const mapped = mapStellarError({ response: { status: 429, headers } });
      expect(mapped.code).toBe(StellarErrorCode.RATE_LIMITED);
    }
    expect(
      mapStellarError({ response: { status: 429, headers: { ignored: 'x', 'Retry-After': '7' } } })
        .retryAfterMs,
    ).toBe(7000);
  });

  it('falls back to UNKNOWN_ERROR defaults for unrecognized error codes', () => {
    const unknown = new StellarKitError('NOT_A_REAL_CODE' as StellarErrorCode, 'weird');
    expect(unknown.isRetryable).toBe(false);
    expect(unknown.suggestedAction).toBeTruthy();
  });

  it('maps timeout, JSON-RPC, and network errors when messages are missing', () => {
    const whitespaceTimeout = mapStellarError({ name: 'TimeoutError', message: '   ' });
    expect(whitespaceTimeout.code).toBe(StellarErrorCode.NETWORK_TIMEOUT);
    expect(whitespaceTimeout.message).toBe('Network request timed out.');

    const rpcNoMessage = mapStellarError({ code: -32603 });
    expect(rpcNoMessage.code).toBe(StellarErrorCode.RPC_ERROR);
    expect(rpcNoMessage.message).toContain('JSON-RPC error -32603');

    const networkNoMessage = mapStellarError({ code: 'ECONNREFUSED' });
    expect(networkNoMessage.code).toBe(StellarErrorCode.NETWORK_UNAVAILABLE);
    expect(networkNoMessage.message).toContain('ECONNREFUSED');
  });

  it('handles additional Soroban simulation, result-code, and retryable message branches', () => {
    expect(mapStellarError({ error: 'expired contract state' }).code).toBe(
      StellarErrorCode.RESTORE_REQUIRED,
    );
    expect(mapStellarError({ error: 'soroban session expired' }).code).toBe(
      StellarErrorCode.SIMULATION_FAILED,
    );
    expect(mapStellarError({ simulation: { error: 123 } }).code).toBe(
      StellarErrorCode.UNKNOWN_ERROR,
    );

    const unknownResultCode = mapStellarError({
      response: {
        data: {
          extras: { result_codes: { transaction: 'tx_unknown' } },
          detail: 'User rejected the request',
        },
      },
    });
    expect(unknownResultCode.code).toBe(StellarErrorCode.USER_REJECTED);

    for (const message of [
      'Rate limit reached',
      'Too many requests',
      'Gateway timeout',
      'Service unavailable',
      'etimedout',
      'econnreset',
    ]) {
      const mapped = mapStellarError(message);
      expect(mapped.code).toBe(StellarErrorCode.UNKNOWN_ERROR);
      expect(mapped.isRetryable).toBe(true);
    }
  });
});
