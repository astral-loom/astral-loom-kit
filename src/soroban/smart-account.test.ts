import { describe, it, expect, vi } from 'vitest';
import {
  Address,
  Keypair,
  SorobanDataBuilder,
  StrKey,
  TransactionBuilder,
  xdr,
  rpc,
} from '@stellar/stellar-sdk';
import {
  buildSmartAccountAuthEntry,
  buildSmartAccountRootInvocation,
  prepareSmartAccountTx,
} from './smart-account';
import { StellarErrorCode, StellarKitError } from '../errors';

const contractAccountId = StrKey.encodeContract(Buffer.alloc(32, 9));
const targetContractId = StrKey.encodeContract(Buffer.alloc(32, 7));
const source = Keypair.random().publicKey();

function makeRootInvocation() {
  return buildSmartAccountRootInvocation({
    contractId: targetContractId,
    method: 'transfer',
    args: [xdr.ScVal.scvU32(10)],
  });
}

function makeRawSimulation(overrides: Record<string, unknown> = {}) {
  return {
    id: 'sim-1',
    latestLedger: 500,
    minResourceFee: '1234',
    transactionData: new SorobanDataBuilder().build().toXDR('base64'),
    results: [{ auth: [], xdr: xdr.ScVal.scvVoid().toXDR('base64') }],
    events: [],
    ...overrides,
  };
}

describe('Soroban smart-account helpers', () => {
  describe('buildSmartAccountAuthEntry', () => {
    it('builds a valid SorobanAuthorizationEntry with custom ScVal signature', () => {
      const signature = xdr.ScVal.scvVec([
        xdr.ScVal.scvBytes(Buffer.from('signer-1-signature')),
        xdr.ScVal.scvBytes(Buffer.from('signer-2-signature')),
      ]);
      const entry = buildSmartAccountAuthEntry({
        contractAccountId,
        rootInvocation: makeRootInvocation(),
        signatureScVal: signature,
        nonce: 42n,
        expirationLedger: 123_456,
      });

      expect(entry).toBeInstanceOf(xdr.SorobanAuthorizationEntry);
      expect(entry.credentials.type).toBe('sorobanCredentialsAddress');
      if (entry.credentials.type !== 'sorobanCredentialsAddress') {
        throw new Error('Expected address credentials');
      }
      const creds = entry.credentials.address;
      expect(creds.nonce).toBe(42n);
      expect(creds.signatureExpirationLedger).toBe(123_456);
      expect(creds.signature.type).toBe('scvVec');
      expect(Address.fromScAddress(creds.address).toString()).toBe(contractAccountId);
      expect(entry.rootInvocation.subInvocations).toEqual([]);
    });

    it('supports arbitrary custom signature structures such as WebAuthn maps', () => {
      const webauthnSignature = xdr.ScVal.scvMap([
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol('authenticator_data'),
          val: xdr.ScVal.scvBytes(Buffer.from([1, 2, 3, 4])),
        }),
        new xdr.ScMapEntry({
          key: xdr.ScVal.scvSymbol('client_data_json'),
          val: xdr.ScVal.scvBytes(Buffer.from('{"type":"webauthn.get"}')),
        }),
      ]);

      const entry = buildSmartAccountAuthEntry({
        contractAccountId,
        rootInvocation: makeRootInvocation(),
        signatureScVal: webauthnSignature,
        nonce: '7',
        expirationLedger: 999,
      });

      const decoded = xdr.SorobanAuthorizationEntry.fromXDR(entry.toXDR('base64'), 'base64');
      expect(decoded.credentials.type).toBe('sorobanCredentialsAddress');
      if (decoded.credentials.type !== 'sorobanCredentialsAddress') {
        throw new Error('Expected address credentials');
      }
      expect(decoded.credentials.address.signature.type).toBe('scvMap');
      expect(decoded.credentials.address.nonce).toBe(7n);
      expect(decoded.credentials.address.signatureExpirationLedger).toBe(999);
    });

    it('rejects invalid contract IDs and out-of-range expiration ledgers', () => {
      const validParams = {
        contractAccountId,
        rootInvocation: makeRootInvocation(),
        signatureScVal: xdr.ScVal.scvBytes(Buffer.from('sig')),
        nonce: 1n,
        expirationLedger: 100,
      };

      expect(() =>
        buildSmartAccountAuthEntry({ ...validParams, contractAccountId: 'NOT_A_CONTRACT' }),
      ).toThrow(StellarKitError);
      expect(() => buildSmartAccountAuthEntry({ ...validParams, expirationLedger: 0 })).toThrow(
        StellarKitError,
      );
      expect(() => buildSmartAccountAuthEntry({ ...validParams, expirationLedger: -5 })).toThrow(
        StellarKitError,
      );
      expect(() => buildSmartAccountAuthEntry({ ...validParams, expirationLedger: 1.5 })).toThrow(
        StellarKitError,
      );
      expect(() =>
        buildSmartAccountAuthEntry({ ...validParams, expirationLedger: 5_000_000_000 }),
      ).toThrow(StellarKitError);
    });

    it('maps validation failures to INVALID_INPUT and rejects invalid payload types', () => {
      const validParams = {
        contractAccountId,
        rootInvocation: makeRootInvocation(),
        signatureScVal: xdr.ScVal.scvBytes(Buffer.from('sig')),
        nonce: 1n,
        expirationLedger: 100,
      };

      try {
        buildSmartAccountAuthEntry({ ...validParams, contractAccountId: 'bad' });
        expect.unreachable('Expected validation error');
      } catch (error) {
        expect(error).toBeInstanceOf(StellarKitError);
        expect((error as StellarKitError).code).toBe(StellarErrorCode.INVALID_INPUT);
      }

      expect(() => buildSmartAccountAuthEntry({ ...validParams, nonce: -1n })).toThrow(
        StellarKitError,
      );
      expect(() => buildSmartAccountAuthEntry({ ...validParams, nonce: 1.5 })).toThrow(
        StellarKitError,
      );
      expect(() =>
        buildSmartAccountAuthEntry({
          ...validParams,
          signatureScVal: 'not-an-scval' as unknown as xdr.ScVal,
        }),
      ).toThrow(StellarKitError);
      expect(() =>
        buildSmartAccountAuthEntry({
          ...validParams,
          rootInvocation: {} as unknown as xdr.SorobanAuthorizedInvocation,
        }),
      ).toThrow(StellarKitError);
    });
  });

  describe('prepareSmartAccountTx', () => {
    it('simulates and assembles a transaction with the smart-account auth entry attached', async () => {
      const mockServer = {
        simulateTransaction: vi.fn().mockResolvedValue(makeRawSimulation()),
      } as unknown as rpc.Server;

      const signature = xdr.ScVal.scvBytes(Buffer.from('webauthn-proof'));
      const tx = await prepareSmartAccountTx({
        contractAccountId,
        signatureScVal: signature,
        nonce: 3n,
        expirationLedger: 10_000,
        contractId: targetContractId,
        method: 'transfer',
        args: [xdr.ScVal.scvU32(10)],
        source,
        sourceSequence: '10',
        network: 'testnet',
        server: mockServer,
      });

      expect(mockServer.simulateTransaction).toHaveBeenCalledTimes(1);
      expect(tx.operations).toHaveLength(1);
      const op = tx.operations[0]!;
      expect(op.type).toBe('invokeHostFunction');
      if (op.type !== 'invokeHostFunction') {
        throw new Error('Expected invokeHostFunction operation');
      }
      const opAuth = op.auth ?? [];
      expect(opAuth).toHaveLength(1);
      const authEntry = opAuth[0]!;
      expect(authEntry.credentials.type).toBe('sorobanCredentialsAddress');
      if (authEntry.credentials.type !== 'sorobanCredentialsAddress') {
        throw new Error('Expected address credentials');
      }
      expect(authEntry.credentials.address.nonce).toBe(3n);
      expect(authEntry.credentials.address.signatureExpirationLedger).toBe(10_000);
      expect(Address.fromScAddress(authEntry.credentials.address.address).toString()).toBe(
        contractAccountId,
      );
      expect(authEntry.credentials.address.signature.type).toBe('scvBytes');

      // Verify the assembled transaction survives an XDR round-trip with the custom auth intact.
      const parsed = TransactionBuilder.fromXDR(tx.toXDR(), 'Test SDF Network ; September 2015');
      const parsedOp = parsed.operations[0]!;
      expect(parsedOp.type).toBe('invokeHostFunction');
      if (parsedOp.type === 'invokeHostFunction') {
        const parsedAuth = parsedOp.auth ?? [];
        expect(parsedAuth).toHaveLength(1);
        expect(parsedAuth[0]!.credentials.type).toBe('sorobanCredentialsAddress');
      }
    });

    it('throws RESTORE_REQUIRED when contract state must be restored', async () => {
      const mockServer = {
        simulateTransaction: vi.fn().mockResolvedValue(
          makeRawSimulation({
            restorePreamble: {
              minResourceFee: '500',
              transactionData: new SorobanDataBuilder().build().toXDR('base64'),
            },
          }),
        ),
      } as unknown as rpc.Server;

      await expect(
        prepareSmartAccountTx({
          contractAccountId,
          signatureScVal: xdr.ScVal.scvBytes(Buffer.from('sig')),
          nonce: 1n,
          expirationLedger: 500,
          contractId: targetContractId,
          method: 'transfer',
          source,
          sourceSequence: '10',
          network: 'testnet',
          server: mockServer,
        }),
      ).rejects.toMatchObject({ code: StellarErrorCode.RESTORE_REQUIRED });
    });

    it('maps RPC simulation errors to StellarKitError', async () => {
      const mockServer = {
        simulateTransaction: vi.fn().mockResolvedValue({
          id: 'sim-err',
          latestLedger: 500,
          error: 'HostError: Error(Contract, #4)',
        }),
      } as unknown as rpc.Server;

      await expect(
        prepareSmartAccountTx({
          contractAccountId,
          signatureScVal: xdr.ScVal.scvBytes(Buffer.from('sig')),
          nonce: 1n,
          expirationLedger: 500,
          contractId: targetContractId,
          method: 'transfer',
          source,
          sourceSequence: '10',
          network: 'testnet',
          server: mockServer,
        }),
      ).rejects.toMatchObject({ code: StellarErrorCode.SIMULATION_FAILED });
    });

    it('rejects an invalid smart-account contract ID before simulating', async () => {
      const simulateTransaction = vi.fn();
      await expect(
        prepareSmartAccountTx({
          contractAccountId: 'GINVALID',
          signatureScVal: xdr.ScVal.scvBytes(Buffer.from('sig')),
          nonce: 1n,
          expirationLedger: 500,
          contractId: targetContractId,
          method: 'transfer',
          source,
          sourceSequence: '10',
          network: 'testnet',
          server: { simulateTransaction } as unknown as rpc.Server,
        }),
      ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
      expect(simulateTransaction).not.toHaveBeenCalled();
    });
  });
});
