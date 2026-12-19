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

  it('extracts error text from result, flat error, and message fields', () => {
    expect(parseSorobanContractError({ result: { error: 'Error(Contract, #2)' } })).toEqual({
      category: 'Contract',
      code: 2,
      raw: 'Error(Contract, #2)',
    });
    expect(
      parseSorobanContractError({
        simulation: { error: '' },
        result: { error: 'Error(Contract, #3)' },
      }),
    ).toEqual({
      category: 'Contract',
      code: 3,
      raw: 'Error(Contract, #3)',
    });
    expect(
      parseSorobanContractError({ simulation: { error: 42 }, error: 'Error(Auth, InvalidAction)' }),
    ).toEqual({
      category: 'Auth',
      name: 'InvalidAction',
      raw: 'Error(Auth, InvalidAction)',
    });
    expect(
      parseSorobanContractError({ result: { error: 42 }, error: 'Error(Storage, MissingValue)' }),
    ).toEqual({
      category: 'Storage',
      name: 'MissingValue',
      raw: 'Error(Storage, MissingValue)',
    });
    expect(parseSorobanContractError({ message: 'HostError: Error(Contract, #5)' })).toEqual({
      category: 'Contract',
      code: 5,
      raw: 'Error(Contract, #5)',
    });
    expect(parseSorobanContractError({ message: '' })).toBeNull();
    expect(parseSorobanContractError({ foo: 'bar' })).toBeNull();
    expect(parseSorobanContractError(false)).toBeNull();
  });

  it('handles ContractSpec entries without switch/udtError/cases and non-string record mappings', () => {
    const partialSpec: SorobanContractSpecLike = {
      entries: [
        {},
        { switch: () => ({ name: 'otherEntry' }) },
        { switch: () => ({ name: 'scSpecEntryUdtErrorEnumV0' }) },
        {
          switch: () => ({ name: 'scSpecEntryUdtErrorEnumV0' }),
          udtErrorEnumV0: () => ({ cases: undefined }),
        },
        {
          switch: () => ({ name: 'scSpecEntryUdtErrorEnumV0' }),
          udtErrorEnumV0: () => ({
            cases: () => [{ value: () => 1, name: () => ({ toString: () => 'One' }) }],
          }),
        },
      ],
    };

    expect(parseSorobanContractError('Error(Contract, #99)', partialSpec)).toEqual({
      category: 'Contract',
      code: 99,
      raw: 'Error(Contract, #99)',
    });
    expect(parseSorobanContractError('Error(Contract, #1)', partialSpec)).toEqual({
      category: 'Contract',
      code: 1,
      name: 'One',
      raw: 'Error(Contract, #1)',
    });
    expect(parseSorobanContractError('Error(Contract, #4)', { entries: [] })).toEqual({
      category: 'Contract',
      code: 4,
      raw: 'Error(Contract, #4)',
    });
    expect(
      parseSorobanContractError('Error(Contract, #4)', { 4: 123 } as unknown as Record<
        number,
        string
      >),
    ).toEqual({
      category: 'Contract',
      code: 4,
      raw: 'Error(Contract, #4)',
    });
  });

  it('returns null when error inspection throws', () => {
    const throwingPayload = {
      get simulation() {
        throw new Error('getter blew up');
      },
    };
    expect(parseSorobanContractError(throwingPayload)).toBeNull();
  });
});
