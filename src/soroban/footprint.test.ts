import { describe, it, expect, vi } from 'vitest';
import { Keypair, SorobanDataBuilder, StrKey, xdr, rpc } from '@stellar/stellar-sdk';
import { buildInvokeContractTx, mergeFootprintKeys, simulateWithCustomFootprint } from './helpers';
import { StellarErrorCode } from '../errors';

const validContractId = StrKey.encodeContract(Buffer.alloc(32, 7));
const source = Keypair.random().publicKey();

function contractCodeKey(fill: number): xdr.LedgerKey {
  return xdr.LedgerKey.contractCode(
    new xdr.LedgerKeyContractCode({ hash: new Uint8Array(32).fill(fill) }),
  );
}

function sampleData(readOnly: xdr.LedgerKey[] = [], readWrite: xdr.LedgerKey[] = []) {
  return new xdr.SorobanTransactionData({
    ext: xdr.SorobanTransactionDataExt.v0(),
    resources: new xdr.SorobanResources({
      footprint: new xdr.LedgerFootprint({ readOnly, readWrite }),
      instructions: 1234,
      diskReadBytes: 4096,
      writeBytes: 2048,
    }),
    resourceFee: 500n,
  });
}

describe('custom footprint simulation', () => {
  describe('mergeFootprintKeys', () => {
    it('deduplicates keys and promotes conflicting keys to readWrite', () => {
      const shared = contractCodeKey(1);
      const onlyRead = contractCodeKey(2);
      const onlyWrite = contractCodeKey(3);
      const base = sampleData([shared, onlyRead], [onlyWrite]);

      const merged = mergeFootprintKeys(base, [shared, contractCodeKey(2)], [shared]);
      expect(merged.resources.footprint.readOnly.map((k) => k.toXDR('hex'))).toEqual([
        onlyRead.toXDR('hex'),
      ]);
      expect(merged.resources.footprint.readWrite.map((k) => k.toXDR('hex'))).toEqual([
        onlyWrite.toXDR('hex'),
        shared.toXDR('hex'),
      ]);
      // Original limits and fee are preserved.
      expect(merged.resources.instructions).toBe(1234);
      expect(merged.resources.diskReadBytes).toBe(4096);
      expect(merged.resources.writeBytes).toBe(2048);
      expect(merged.resourceFee).toBe(500n);

      // Serialization round-trip preserves the data.
      const roundTrip = xdr.SorobanTransactionData.fromXDR(merged.toXDR());
      expect(roundTrip.toXDR('hex')).toBe(merged.toXDR('hex'));
    });
  });

  describe('simulateWithCustomFootprint', () => {
    it('attaches merged footprint data before assembling', async () => {
      const tx = buildInvokeContractTx({
        contractId: validContractId,
        method: 'balance',
        source,
        sourceSequence: '5',
        network: 'testnet',
      });
      const base = sampleData([], [contractCodeKey(4)]);
      const extra = contractCodeKey(5);
      const mockServer = {
        simulateTransaction: vi.fn().mockResolvedValue({
          _parsed: true,
          id: '1',
          latestLedger: 20,
          minResourceFee: '100',
          transactionData: new SorobanDataBuilder(base),
          result: { retval: xdr.ScVal.scvVoid(), auth: [] },
        }),
      } as unknown as rpc.Server;

      const result = await simulateWithCustomFootprint({
        transaction: tx,
        network: 'testnet',
        server: mockServer,
        extraReadOnly: [extra],
      });

      expect(
        result.transactionData.resources.footprint.readOnly.map((k) => k.toXDR('hex')),
      ).toEqual([extra.toXDR('hex')]);
      expect(result.transaction.operations[0]!.type).toBe('invokeHostFunction');
      const attached = result.transaction.toEnvelope();
      expect(attached.type).toBe('envelopeTypeTx');
      if (attached.type === 'envelopeTypeTx' && attached.value.tx.ext.type === 'sorobanData') {
        expect(attached.value.tx.ext.value.toXDR('hex')).toBe(result.transactionData.toXDR('hex'));
      }
    });

    it('applies auth overrides to invokeHostFunction operations', async () => {
      const tx = buildInvokeContractTx({
        contractId: validContractId,
        method: 'balance',
        source,
        sourceSequence: '5',
        network: 'testnet',
      });
      const mockServer = {
        simulateTransaction: vi.fn().mockResolvedValue({
          _parsed: true,
          id: '1',
          latestLedger: 20,
          minResourceFee: '100',
          transactionData: new SorobanDataBuilder(sampleData()),
          result: { retval: xdr.ScVal.scvVoid(), auth: [] },
        }),
      } as unknown as rpc.Server;

      const authOverride = new xdr.SorobanAuthorizationEntry({
        credentials: xdr.SorobanCredentials.sorobanCredentialsSourceAccount(),
        rootInvocation: new xdr.SorobanAuthorizedInvocation({
          function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(
            new xdr.InvokeContractArgs({
              contractAddress: xdr.ScAddress.scAddressTypeContract(
                new xdr.ContractId(Buffer.alloc(32, 7)),
              ),
              functionName: 'balance',
              args: [],
            }),
          ),
          subInvocations: [],
        }),
      });

      const result = await simulateWithCustomFootprint({
        transaction: tx,
        network: 'testnet',
        server: mockServer,
        authOverrides: [authOverride],
      });
      expect(result.transaction.operations[0]!.type).toBe('invokeHostFunction');
    });

    it('maps simulation errors to StellarKitError', async () => {
      const tx = buildInvokeContractTx({
        contractId: validContractId,
        method: 'balance',
        source,
        sourceSequence: '5',
        network: 'testnet',
      });
      const mockServer = {
        simulateTransaction: vi.fn().mockResolvedValue({
          id: '1',
          latestLedger: 20,
          error: 'HostError: failed',
        }),
      } as unknown as rpc.Server;

      await expect(
        simulateWithCustomFootprint({
          transaction: tx,
          network: 'testnet',
          server: mockServer,
          extraReadOnly: [contractCodeKey(1)],
        }),
      ).rejects.toMatchObject({ code: StellarErrorCode.SIMULATION_FAILED });
    });
  });
});
