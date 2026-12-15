import { describe, it, expect, vi } from 'vitest';
import { Keypair, Networks, StrKey, Transaction, rpc, xdr } from '@stellar/stellar-sdk';
import {
  buildInvokeContractTx,
  jsToScVal,
  prepareContractTx,
  readContract,
  scValToJs,
  simulateContractCall,
  submitAndPollTx,
} from './helpers';
import { LoomRequestCache } from '../network';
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
    });

    it('rejects invalid address input for address type hint', () => {
      expect(() => jsToScVal(123, 'address')).toThrow(StellarKitError);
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
  });

  describe('simulateContractCall & readContract', () => {
    it('coalesces ten identical reads and partitions by arguments, network and caller', async () => {
      const simulateTransaction = vi.fn().mockResolvedValue({
        id: '1',
        latestLedger: 1000,
        minResourceFee: '1234',
        transactionData: {},
        result: { retval: jsToScVal(500n, 'i128'), auth: [] },
      });
      const request = {
        contractId: validContractId,
        method: 'balance',
        network: 'testnet' as const,
        server: { simulateTransaction } as unknown as rpc.Server,
        cache: new LoomRequestCache(),
      };
      const read = () => readContract({ ...request, args: [jsToScVal(42, 'u32')] });
      expect(await Promise.all(Array.from({ length: 10 }, read))).toEqual(Array(10).fill(500n));
      await read();
      expect(simulateTransaction).toHaveBeenCalledTimes(1);
      const first = { ...request, args: [jsToScVal(42, 'u32')] };
      await readContract({ ...first, args: [jsToScVal(43, 'u32')] });
      await readContract({ ...first, method: 'total' });
      await readContract({ ...first, contractId: StrKey.encodeContract(Buffer.alloc(32, 8)) });
      await readContract({ ...first, network: 'mainnet' });
      await readContract({ ...first, source: validAccount });
      await readContract({ ...first, server: { simulateTransaction } as unknown as rpc.Server });
      expect(simulateTransaction).toHaveBeenCalledTimes(7);
    });

    it('retries after a shared simulation failure without losing the error code', async () => {
      const simulateTransaction = vi
        .fn()
        .mockResolvedValueOnce({
          id: '3',
          latestLedger: 1000,
          error: 'HostError: Error(Contract, #4)',
        })
        .mockResolvedValue({
          id: '4',
          latestLedger: 1001,
          minResourceFee: '1234',
          transactionData: {},
          result: { retval: jsToScVal(7, 'u32'), auth: [] },
        });
      const params = {
        contractId: validContractId,
        method: 'count',
        network: 'testnet' as const,
        server: { simulateTransaction } as unknown as rpc.Server,
        cache: new LoomRequestCache(),
      };
      const failures = [readContract(params), readContract(params)];
      await Promise.all(
        failures.map((failure) =>
          expect(failure).rejects.toMatchObject({
            code: StellarErrorCode.SIMULATION_FAILED,
          }),
        ),
      );
      await expect(readContract(params)).resolves.toBe(7);
      expect(simulateTransaction).toHaveBeenCalledTimes(2);
    });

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
  });
});
