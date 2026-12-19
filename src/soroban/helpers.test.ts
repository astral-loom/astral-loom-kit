import { describe, it, expect, vi } from 'vitest';
import { Keypair, Memo, Networks, StrKey, Transaction, rpc, xdr } from '@stellar/stellar-sdk';
import {
  buildInvokeContractTx,
  jsToScVal,
  prepareContractTx,
  readContract,
  scValToJs,
  simulateContractCall,
  submitAndPollTx,
} from './helpers';
import { StellarErrorCode, StellarKitError } from '../errors';

const validContractId = StrKey.encodeContract(Buffer.alloc(32, 7));
const validAccount = Keypair.random().publicKey();

describe('Soroban Helpers', () => {
  describe('jsToScVal & scValToJs', () => {
    it('encodes and decodes primitive and typed Soroban ScVals', () => {
      const sym = jsToScVal('transfer', 'symbol');
      expect(sym.type).toBe('scvSymbol');
      expect(scValToJs(sym)).toBe('transfer');

      const u32 = jsToScVal(42, 'u32');
      expect(u32.type).toBe('scvU32');
      expect(scValToJs(u32)).toBe(42);

      const i128 = jsToScVal(1000n, 'i128');
      expect(i128.type).toBe('scvI128');
      expect(scValToJs(i128)).toBe(1000n);

      const addr = jsToScVal(validAccount, 'address');
      expect(addr.type).toBe('scvAddress');
      expect(scValToJs(addr)).toBe(validAccount);

      const v = jsToScVal(undefined, 'void');
      expect(v.type).toBe('scvVoid');
      expect(scValToJs(v)).toBeNull();

      const emptyBytes = jsToScVal(new Uint8Array(0), 'bytes');
      expect(emptyBytes.type).toBe('scvBytes');
      expect(Uint8Array.from(scValToJs<Uint8Array>(emptyBytes))).toEqual(new Uint8Array(0));

      const nested = { amount: 500n, tags: ['a', 'b'], active: true };
      expect(scValToJs(jsToScVal(nested))).toEqual(nested);
    });

    it('rejects invalid address input for address type hint', () => {
      expect(() => jsToScVal(123, 'address')).toThrow(StellarKitError);
      expect(() => jsToScVal('G_INVALID_STRKEY', 'address')).toThrow(StellarKitError);
    });

    it('maps out-of-range integers and invalid ScVal inputs to StellarKitError', () => {
      expect(() => jsToScVal(2147483648, 'i32')).toThrow(StellarKitError);
      expect(() => jsToScVal(-1, 'u32')).toThrow(StellarKitError);
      expect(() => jsToScVal(1n << 128n, 'u128')).toThrow(StellarKitError);
      expect(() => scValToJs(null as unknown as xdr.ScVal)).toThrow(StellarKitError);
    });

    it('infers ScVal types without a hint and maps decode failures', () => {
      const inferred = jsToScVal('hello');
      expect(inferred.type).toBe('scvString');
      expect(scValToJs(inferred)).toBe('hello');
      expect(() => scValToJs(null as unknown as xdr.ScVal)).toThrow(StellarKitError);
    });
  });

  describe('buildInvokeContractTx', () => {
    it('builds a valid invokeHostFunction transaction', () => {
      const tx = buildInvokeContractTx({
        contractId: validContractId,
        method: 'balance',
        args: [jsToScVal(validAccount, 'address')],
        source: validAccount,
        sourceSequence: '10',
        network: 'testnet',
      });

      expect(tx).toBeInstanceOf(Transaction);
      expect(tx.networkPassphrase).toBe(Networks.TESTNET);
      expect(tx.operations).toHaveLength(1);
      expect(tx.operations[0].type).toBe('invokeHostFunction');
    });

    it('throws StellarKitError for invalid contract ID or empty method', () => {
      expect(() =>
        buildInvokeContractTx({
          contractId: 'NOT_A_CONTRACT',
          method: 'balance',
          source: validAccount,
          sourceSequence: '1',
          network: 'testnet',
        }),
      ).toThrow(StellarKitError);

      expect(() =>
        buildInvokeContractTx({
          contractId: validContractId,
          method: '   ',
          source: validAccount,
          sourceSequence: '1',
          network: 'testnet',
        }),
      ).toThrow(StellarKitError);
    });

    it('applies custom fee and timeout when provided', () => {
      const tx = buildInvokeContractTx({
        contractId: validContractId,
        method: 'deposit',
        source: validAccount,
        sourceSequence: '11',
        network: 'testnet',
        fee: '500',
        timeout: 42,
      });

      expect(tx.fee).toBe('500');
      expect(tx.timeBounds?.maxTime).toBeDefined();
    });

    it('rejects memos on Soroban transactions with a mapped error', () => {
      expect(() =>
        buildInvokeContractTx({
          contractId: validContractId,
          method: 'deposit',
          source: validAccount,
          sourceSequence: '11',
          network: 'testnet',
          memo: Memo.text('deposit-1'),
        }),
      ).toThrow(StellarKitError);
    });
  });

  describe('simulateContractCall & readContract', () => {
    it('decodes successful simulation return value', async () => {
      const mockServer = {
        simulateTransaction: vi.fn().mockResolvedValue({
          id: '1',
          latestLedger: 1000,
          minResourceFee: '1234',
          transactionData: {},
          result: { retval: jsToScVal(500n, 'i128'), auth: [] },
        }),
      } as unknown as rpc.Server;

      const value = await readContract<bigint>({
        contractId: validContractId,
        method: 'balance',
        args: [jsToScVal(validAccount, 'address')],
        network: 'testnet',
        server: mockServer,
      });

      expect(value).toBe(500n);
      expect(mockServer.simulateTransaction).toHaveBeenCalledTimes(1);
    });

    it('returns restore status when RPC reports restorePreamble', async () => {
      const tx = buildInvokeContractTx({
        contractId: validContractId,
        method: 'balance',
        source: validAccount,
        sourceSequence: '0',
        network: 'testnet',
      });

      const mockServer = {
        simulateTransaction: vi.fn().mockResolvedValue({
          id: '2',
          latestLedger: 1000,
          minResourceFee: '100',
          transactionData: {},
          restorePreamble: { minResourceFee: '500', transactionData: {} },
        }),
      } as unknown as rpc.Server;

      const res = await simulateContractCall({
        transaction: tx,
        network: 'testnet',
        server: mockServer,
      });

      expect(res.status).toBe('restore');
    });

    it('throws StellarKitError(SIMULATION_FAILED) on RPC simulation error', async () => {
      const mockServer = {
        simulateTransaction: vi.fn().mockResolvedValue({
          id: '3',
          latestLedger: 1000,
          error: 'HostError: Error(Contract, #4)',
        }),
      } as unknown as rpc.Server;

      await expect(
        readContract({
          contractId: validContractId,
          method: 'fail',
          network: 'testnet',
          server: mockServer,
        }),
      ).rejects.toMatchObject({
        code: StellarErrorCode.SIMULATION_FAILED,
      });
    });

    it('returns success with no decoded result when simulation has no return value', async () => {
      const mockServer = {
        simulateTransaction: vi.fn().mockResolvedValue({
          id: '5',
          latestLedger: 1000,
          minResourceFee: '10',
          transactionData: {},
        }),
      } as unknown as rpc.Server;
      const tx = buildInvokeContractTx({
        contractId: validContractId,
        method: 'ping',
        source: validAccount,
        sourceSequence: '0',
        network: 'testnet',
      });

      const res = await simulateContractCall({
        transaction: tx,
        network: 'testnet',
        server: mockServer,
      });

      expect(res.status).toBe('success');
      if (res.status === 'success') {
        expect(res.retval).toBeUndefined();
        expect(res.decodedResult).toBeUndefined();
      }
    });

    it('throws RESTORE_REQUIRED when a read-only call needs state restoration', async () => {
      const mockServer = {
        simulateTransaction: vi.fn().mockResolvedValue({
          id: '6',
          latestLedger: 1000,
          minResourceFee: '100',
          transactionData: {},
          restorePreamble: { minResourceFee: '500', transactionData: {} },
        }),
      } as unknown as rpc.Server;

      await expect(
        readContract({
          contractId: validContractId,
          method: 'balance',
          network: 'testnet',
          server: mockServer,
        }),
      ).rejects.toMatchObject({
        code: StellarErrorCode.RESTORE_REQUIRED,
      });
    });
  });

  describe('prepareContractTx', () => {
    it('throws RESTORE_REQUIRED when contract state needs restoration', async () => {
      const mockServer = {
        simulateTransaction: vi.fn().mockResolvedValue({
          id: '4',
          latestLedger: 1000,
          minResourceFee: '100',
          transactionData: {},
          restorePreamble: { minResourceFee: '500', transactionData: {} },
        }),
      } as unknown as rpc.Server;

      await expect(
        prepareContractTx({
          contractId: validContractId,
          method: 'increment',
          source: validAccount,
          sourceSequence: '10',
          network: 'testnet',
          server: mockServer,
        }),
      ).rejects.toMatchObject({
        code: StellarErrorCode.RESTORE_REQUIRED,
      });
    });

    it('assembles the prepared transaction after a successful simulation', async () => {
      const sorobanData = new xdr.SorobanTransactionData({
        ext: xdr.SorobanTransactionDataExt.v0(),
        resources: new xdr.SorobanResources({
          footprint: new xdr.LedgerFootprint({ readOnly: [], readWrite: [] }),
          instructions: 0,
          diskReadBytes: 0,
          writeBytes: 0,
        }),
        resourceFee: 100n,
      });
      const mockServer = {
        simulateTransaction: vi.fn().mockResolvedValue({
          _parsed: true,
          id: '7',
          latestLedger: 1000,
          minResourceFee: '100',
          transactionData: { build: () => sorobanData },
          result: { retval: jsToScVal(1, 'u32'), auth: [] },
        }),
      } as unknown as rpc.Server;

      const prepared = await prepareContractTx({
        contractId: validContractId,
        method: 'increment',
        source: validAccount,
        sourceSequence: '10',
        network: 'testnet',
        server: mockServer,
      });

      expect(prepared).toBeInstanceOf(Transaction);
      expect(prepared.operations).toHaveLength(1);
    });
  });

  describe('submitAndPollTx', () => {
    it('submits and polls until SUCCESS, returning decoded result', async () => {
      const tx = buildInvokeContractTx({
        contractId: validContractId,
        method: 'increment',
        source: validAccount,
        sourceSequence: '10',
        network: 'testnet',
      });

      const mockServer = {
        sendTransaction: vi.fn().mockResolvedValue({ status: 'PENDING', hash: 'abc123' }),
        getTransaction: vi
          .fn()
          .mockResolvedValueOnce({ status: rpc.Api.GetTransactionStatus.NOT_FOUND })
          .mockResolvedValueOnce({
            status: rpc.Api.GetTransactionStatus.SUCCESS,
            ledger: 9999,
            returnValue: xdr.ScVal.scvU32(7),
          }),
      } as unknown as rpc.Server;

      const result = await submitAndPollTx<number>({
        transaction: tx,
        network: 'testnet',
        server: mockServer,
        pollIntervalMs: 0,
        maxAttempts: 5,
      });

      expect(result.hash).toBe('abc123');
      expect(result.ledger).toBe(9999);
      expect(result.decodedResult).toBe(7);
      expect(mockServer.getTransaction).toHaveBeenCalledTimes(2);
    });

    it('throws when sendTransaction returns ERROR or polling times out', async () => {
      const tx = buildInvokeContractTx({
        contractId: validContractId,
        method: 'increment',
        source: validAccount,
        sourceSequence: '10',
        network: 'testnet',
      });

      const errServer = {
        sendTransaction: vi.fn().mockResolvedValue({ status: 'ERROR', hash: 'bad' }),
      } as unknown as rpc.Server;

      await expect(
        submitAndPollTx({ transaction: tx, network: 'testnet', server: errServer }),
      ).rejects.toMatchObject({ code: StellarErrorCode.SIMULATION_FAILED });

      const timeoutServer = {
        sendTransaction: vi.fn().mockResolvedValue({ status: 'PENDING', hash: 'slow' }),
        getTransaction: vi
          .fn()
          .mockResolvedValue({ status: rpc.Api.GetTransactionStatus.NOT_FOUND }),
      } as unknown as rpc.Server;

      await expect(
        submitAndPollTx({
          transaction: tx,
          network: 'testnet',
          server: timeoutServer,
          pollIntervalMs: 0,
          maxAttempts: 2,
        }),
      ).rejects.toMatchObject({ code: StellarErrorCode.TX_EXPIRED });
    });

    it('throws when the transaction fails on-chain', async () => {
      const tx = buildInvokeContractTx({
        contractId: validContractId,
        method: 'increment',
        source: validAccount,
        sourceSequence: '10',
        network: 'testnet',
      });
      const failedServer = {
        sendTransaction: vi.fn().mockResolvedValue({ status: 'PENDING', hash: 'failedhash' }),
        getTransaction: vi.fn().mockResolvedValue({
          status: rpc.Api.GetTransactionStatus.FAILED,
          ledger: 12,
        }),
      } as unknown as rpc.Server;

      await expect(
        submitAndPollTx({
          transaction: tx,
          network: 'testnet',
          server: failedServer,
          pollIntervalMs: 0,
          maxAttempts: 2,
        }),
      ).rejects.toMatchObject({ code: StellarErrorCode.SIMULATION_FAILED });
    });

    it('accepts a base64 XDR string, waits between polls, and handles missing return values', async () => {
      const tx = buildInvokeContractTx({
        contractId: validContractId,
        method: 'increment',
        source: validAccount,
        sourceSequence: '10',
        network: 'testnet',
      });
      const mockServer = {
        sendTransaction: vi.fn().mockResolvedValue({ status: 'PENDING', hash: 'delayhash' }),
        getTransaction: vi
          .fn()
          .mockResolvedValueOnce({ status: rpc.Api.GetTransactionStatus.NOT_FOUND })
          .mockResolvedValueOnce({
            status: rpc.Api.GetTransactionStatus.SUCCESS,
            ledger: 55,
          }),
      } as unknown as rpc.Server;

      const result = await submitAndPollTx<number>({
        transaction: tx.toXDR(),
        network: 'testnet',
        rpcUrl: 'https://rpc.example.com',
        server: mockServer,
        pollIntervalMs: 1,
        maxAttempts: 3,
      });

      expect(result.hash).toBe('delayhash');
      expect(result.ledger).toBe(55);
      expect(result.returnValue).toBeUndefined();
      expect(result.decodedResult).toBeUndefined();
      expect(mockServer.getTransaction).toHaveBeenCalledTimes(2);
    });
  });
});
