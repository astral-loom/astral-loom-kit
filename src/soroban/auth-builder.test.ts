import { describe, it, expect } from 'vitest';
import { Address, Keypair, StrKey, xdr } from '@stellar/stellar-sdk';
import {
  buildAddressAuthEntry,
  inspectAuthEntry,
  type AuthInvocationSummary,
} from './auth-builder';
import { StellarErrorCode, StellarKitError } from '../errors';

const account = Keypair.random().publicKey();
const contractId = StrKey.encodeContract(Buffer.alloc(32, 7));
const subContractId = StrKey.encodeContract(Buffer.alloc(32, 8));

function makeInvocation(
  contract: string,
  name: string,
  children: xdr.SorobanAuthorizedInvocation[] = [],
) {
  return new xdr.SorobanAuthorizedInvocation({
    function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
      new xdr.InvokeContractArgs({
        contractAddress: new Address(contract).toScAddress(),
        functionName: name,
        args: [xdr.ScVal.scvU64(xdr.Uint64.fromString('9007199254740993'))],
      }),
    ),
    subInvocations: children,
  });
}

describe('Soroban auth builder', () => {
  it('builds an address auth entry that round-trips nested invocations through base64 XDR', () => {
    const nested = makeInvocation(subContractId, 'nested');
    const root = makeInvocation(contractId, 'root', [nested]);
    const entry = buildAddressAuthEntry({
      address: account,
      nonce: 42,
      signatureExpirationLedger: 500,
      rootInvocation: root,
    });

    expect(entry).toBeInstanceOf(xdr.SorobanAuthorizationEntry);
    const decoded = xdr.SorobanAuthorizationEntry.fromXDR(entry.toXDR('base64'), 'base64');
    const inspected = inspectAuthEntry(decoded);

    expect(inspected.credentialType).toBe('sorobanCredentialsAddress');
    expect(inspected.address).toBe(account);
    expect(inspected.nonce).toBe('42');
    expect(inspected.signatureExpirationLedger).toBe(500);
    expect(inspected.rootInvocation.contractId).toBe(contractId);
    expect(inspected.rootInvocation.functionName).toBe('root');
    expect(inspected.rootInvocation.args).toEqual(['9007199254740993']);
    expect(inspected.rootInvocation.subInvocations[0]).toMatchObject({
      contractId: subContractId,
      functionName: 'nested',
    });
    expect(() => JSON.stringify(inspected)).not.toThrow();
  });

  it('accepts plain invocation summaries when building auth entries', () => {
    const summary: AuthInvocationSummary = {
      contractId,
      functionName: 'transfer',
      args: [1, 'hello'],
      subInvocations: [],
    };
    const entry = buildAddressAuthEntry({
      address: account,
      nonce: '0',
      signatureExpirationLedger: 1,
      rootInvocation: summary,
    });
    const inspected = inspectAuthEntry(entry.toXDR('base64'));
    expect(inspected.contractId).toBe(contractId);
    expect(inspected.functionName).toBe('transfer');
    expect(inspected.args).toEqual(['1', 'hello']);
  });

  it('throws StellarKitError for invalid XDR and out-of-range fields', () => {
    expect(() => inspectAuthEntry('not-valid-xdr')).toThrow(StellarKitError);
    expect(() =>
      buildAddressAuthEntry({
        address: 'invalid',
        nonce: 1,
        signatureExpirationLedger: 10,
        rootInvocation: makeInvocation(contractId, 'root'),
      }),
    ).toThrow(StellarKitError);
    expect(() =>
      buildAddressAuthEntry({
        address: account,
        nonce: -1,
        signatureExpirationLedger: 10,
        rootInvocation: makeInvocation(contractId, 'root'),
      }),
    ).toThrow(StellarKitError);
    expect(() =>
      buildAddressAuthEntry({
        address: account,
        nonce: 1,
        signatureExpirationLedger: 0,
        rootInvocation: makeInvocation(contractId, 'root'),
      }),
    ).toThrow(StellarKitError);
    try {
      inspectAuthEntry('bad');
    } catch (error) {
      expect((error as StellarKitError).code).toBe(StellarErrorCode.TRANSACTION_MALFORMED);
    }
  });
});
