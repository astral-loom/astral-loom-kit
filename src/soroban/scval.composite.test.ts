import { describe, expect, it } from 'vitest';
import { Keypair, xdr } from '@stellar/stellar-sdk';
import { jsToScVal, scValToJs, type ScValTypeHint } from './helpers';
import { StellarErrorCode, StellarKitError } from '../errors';

describe('composite ScVal hints', () => {
  it('round-trips nested structs, maps, vectors, options, bytesN, u256, and i256', () => {
    const owner = Keypair.random().publicKey();
    const hint: ScValTypeHint = {
      type: 'struct',
      fields: {
        owner: 'address',
        balances: {
          type: 'map',
          keyType: 'symbol',
          valueType: 'i128',
        },
        history: {
          type: 'vec',
          elementType: {
            type: 'struct',
            fields: {
              amount: 'u256',
              memo: { type: 'option', innerType: 'string' },
              hash: { type: 'bytesN', length: 4 },
            },
          },
        },
        signed: 'i256',
        note: { type: 'option', innerType: 'string' },
      },
    };
    const value = {
      owner,
      balances: new Map<string, bigint>([
        ['xlm', 100n],
        ['usdc', -50n],
      ]),
      history: [
        {
          amount: (1n << 200n) + 7n,
          memo: 'hello',
          hash: new Uint8Array([1, 2, 3, 4]),
        },
        {
          amount: 0n,
          memo: null,
          hash: 'aabbccdd',
        },
      ],
      signed: -(1n << 255n) + 3n,
      note: null,
    };

    const scVal = jsToScVal(value, hint);
    expect(scVal.type).toBe('scvMap');
    const decoded = scValToJs<Record<string, unknown>>(scVal);
    expect(decoded).toEqual({
      ...value,
      balances: { xlm: 100n, usdc: -50n },
      history: [
        { amount: (1n << 200n) + 7n, memo: 'hello', hash: new Uint8Array([1, 2, 3, 4]) },
        { amount: 0n, memo: null, hash: new Uint8Array([0xaa, 0xbb, 0xcc, 0xdd]) },
      ],
    });
  });

  it('supports bigint strings and bytes hex decoding options recursively', () => {
    const scVal = jsToScVal(
      {
        amount: 123456789012345678901234567890n,
        payload: new Uint8Array([0xde, 0xad, 0xbe, 0xef]),
      },
      {
        type: 'struct',
        fields: {
          amount: 'u256',
          payload: { type: 'bytesN', length: 4 },
        },
      },
    );
    expect(scValToJs(scVal, { bigIntAsString: true, bytesAsHex: true })).toEqual({
      amount: '123456789012345678901234567890',
      payload: 'deadbeef',
    });
  });

  it('validates bytesN length and integer ranges with StellarKitError', () => {
    const expectInvalid = (fn: () => unknown) => {
      try {
        fn();
        throw new Error('expected function to throw');
      } catch (error) {
        expect(error).toBeInstanceOf(StellarKitError);
        expect((error as StellarKitError).code).toBe(StellarErrorCode.INVALID_INPUT);
      }
    };

    expectInvalid(() => jsToScVal(new Uint8Array([1, 2]), { type: 'bytesN', length: 4 }));
    expectInvalid(() => jsToScVal('abcd', { type: 'bytesN', length: 3 }));
    expectInvalid(() => jsToScVal(-1n, 'u256'));
    expectInvalid(() => jsToScVal(1n << 255n, 'i256'));
    expectInvalid(() => jsToScVal('not-an-int', 'u128'));
    expectInvalid(() => jsToScVal({}, { type: 'struct', fields: { required: 'u32' } }));
    expect(jsToScVal('  42 ', 'u256').type).toBe('scvU256');
    expect(scValToJs(jsToScVal('42', 'i256'), { bigIntAsString: true })).toBe('42');
  });

  it('keeps scalar jsToScVal behavior unchanged', () => {
    expect(scValToJs(jsToScVal(42, 'u32'))).toBe(42);
    expect(scValToJs(jsToScVal('transfer', 'symbol'))).toBe('transfer');
    expect(scValToJs(jsToScVal(undefined, 'void'))).toBeNull();
    expect(jsToScVal(1n, 'i256').type).toBe('scvI256');
    expect((jsToScVal(1n, 'u256') as xdr.ScVal).type).toBe('scvU256');
  });
});
