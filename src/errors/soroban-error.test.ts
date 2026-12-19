import { describe, it, expect } from 'vitest';
import { parseSorobanContractError, type SorobanContractSpecLike } from './soroban-error';
import { mapStellarError, StellarErrorCode } from './mapper';

describe('parseSorobanContractError', () => {
  it('parses custom numeric contract errors with and without customErrorMap', () => {
    const raw = 'HostError: Error(Contract, #4)';
    expect(parseSorobanContractError(raw)).toEqual({
      category: 'Contract',
      code: 4,
      raw: 'Error(Contract, #4)',
    });

    const errorMap = { 4: 'InsufficientCollateral', 7: 'Paused' };
    expect(parseSorobanContractError(raw, errorMap)).toEqual({
      category: 'Contract',
      code: 4,
      name: 'InsufficientCollateral',
      raw: 'Error(Contract, #4)',
    });
  });

  it('resolves custom contract error names from a ContractSpec-like object', () => {
    const mockSpec: SorobanContractSpecLike = {
      entries: [
        {
          switch: () => ({ name: 'scSpecEntryUdtErrorEnumV0' }),
          udtErrorEnumV0: () => ({
            cases: () => [
              { value: () => 1, name: () => ({ toString: () => 'Unauthorized' }) },
              { value: () => 12, name: () => ({ toString: () => 'AlreadyInitialized' }) },
            ],
          }),
        },
      ],
    };

    const parsed = parseSorobanContractError('HostError: Error(Contract, #12)', mockSpec);
    expect(parsed).toEqual({
      category: 'Contract',
      code: 12,
      name: 'AlreadyInitialized',
      raw: 'Error(Contract, #12)',
    });
  });

  it('parses named host error categories (Auth, Budget, Storage, WasmVm, etc.)', () => {
    expect(parseSorobanContractError('HostError: Error(Auth, InvalidAction)')).toEqual({
      category: 'Auth',
      name: 'InvalidAction',
      raw: 'Error(Auth, InvalidAction)',
    });

    expect(parseSorobanContractError('Error(Budget, ExceededLimit)')).toEqual({
      category: 'Budget',
      name: 'ExceededLimit',
      raw: 'Error(Budget, ExceededLimit)',
    });

    expect(parseSorobanContractError('Error(Storage, MissingValue)')).toEqual({
      category: 'Storage',
      name: 'MissingValue',
      raw: 'Error(Storage, MissingValue)',
    });
  });

  it('extracts Soroban errors from Error instances and RPC response objects', () => {
    const err = new Error('Simulation failed: HostError: Error(Contract, #9)');
    expect(parseSorobanContractError(err, { 9: 'SlippageExceeded' })).toEqual({
      category: 'Contract',
      code: 9,
      name: 'SlippageExceeded',
      raw: 'Error(Contract, #9)',
    });

    const rpcPayload = {
      simulation: { error: 'HostError: Error(WasmVm, InvalidAction)' },
    };
    expect(parseSorobanContractError(rpcPayload)).toEqual({
      category: 'WasmVm',
      name: 'InvalidAction',
      raw: 'Error(WasmVm, InvalidAction)',
    });
  });

  it('returns null cleanly for non-Soroban errors without throwing', () => {
    expect(parseSorobanContractError(null)).toBeNull();
    expect(parseSorobanContractError(undefined)).toBeNull();
    expect(parseSorobanContractError(42)).toBeNull();
    expect(parseSorobanContractError('Network timeout')).toBeNull();
    expect(parseSorobanContractError(new Error('tx_bad_auth'))).toBeNull();
    expect(parseSorobanContractError('Error(UnknownCategory, #1)')).toBeNull();
  });

  it('attaches sorobanError onto StellarKitError via mapStellarError', () => {
    const mapped = mapStellarError({
      error: 'HostError: Error(Contract, #4)',
      latestLedger: 12345,
    });
    expect(mapped.code).toBe(StellarErrorCode.SIMULATION_FAILED);
    expect(mapped.sorobanError).toEqual({
      category: 'Contract',
      code: 4,
      raw: 'Error(Contract, #4)',
    });

    const budgetMapped = mapStellarError({
      simulation: { error: 'HostError: Error(Budget, ExceededLimit)' },
    });
    expect(budgetMapped.code).toBe(StellarErrorCode.RESOURCE_EXHAUSTED);
    expect(budgetMapped.sorobanError).toEqual({
      category: 'Budget',
      name: 'ExceededLimit',
      raw: 'Error(Budget, ExceededLimit)',
    });
  });
});
