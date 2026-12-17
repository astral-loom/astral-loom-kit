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
});
