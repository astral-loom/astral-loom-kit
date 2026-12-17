import { describe, it, expect, vi } from 'vitest';
import {
  Account,
  Keypair,
  MuxedAccount,
  Networks,
  StrKey,
  Transaction,
  rpc,
  xdr,
} from '@stellar/stellar-sdk';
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
const validKeypair = Keypair.random();
const validAccount = validKeypair.publicKey();
const validMuxedAccount = new MuxedAccount(new Account(validAccount, '1'), '99').accountId();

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

    it('accepts matching passphrases across mainnet, testnet, and futurenet for Transaction and XDR (#162)', async () => {
      for (const network of ['mainnet', 'testnet', 'futurenet'] as const) {
        const tx = buildInvokeContractTx({
          contractId: validContractId,
          method: 'increment',
          source: validAccount,
          sourceSequence: '10',
          network,
        });
        tx.sign(validKeypair);

        const mockServer = {
          sendTransaction: vi
            .fn()
            .mockResolvedValue({ status: 'PENDING', hash: `hash_${network}` }),
          getTransaction: vi.fn().mockResolvedValue({
            status: rpc.Api.GetTransactionStatus.SUCCESS,
            ledger: 123,
            returnValue: xdr.ScVal.scvU32(1),
          }),
        } as unknown as rpc.Server;

        const resObj = await submitAndPollTx<number>({
          transaction: tx,
          network,
          server: mockServer,
          pollIntervalMs: 0,
          maxAttempts: 2,
        });
        expect(resObj.hash).toBe(`hash_${network}`);

        const resXdr = await submitAndPollTx<number>({
          transaction: tx.toXDR(),
          network,
          server: mockServer,
          pollIntervalMs: 0,
          maxAttempts: 2,
        });
        expect(resXdr.hash).toBe(`hash_${network}`);
      }
    });

    it('throws NETWORK_MISMATCH before RPC call when Transaction or signed XDR passphrase diverges (#162)', async () => {
      const pairs = [
        ['testnet', 'mainnet'],
        ['mainnet', 'testnet'],
        ['futurenet', 'testnet'],
        ['mainnet', 'futurenet'],
      ] as const;

      for (const [builtNetwork, targetNetwork] of pairs) {
        const tx = buildInvokeContractTx({
          contractId: validContractId,
          method: 'increment',
          source: validAccount,
          sourceSequence: '10',
          network: builtNetwork,
        });
        tx.sign(validKeypair);

        const mockServer = {
          sendTransaction: vi.fn(),
          getTransaction: vi.fn(),
        } as unknown as rpc.Server;

        await expect(
          submitAndPollTx({
            transaction: tx,
            network: targetNetwork,
            server: mockServer,
          }),
        ).rejects.toMatchObject({ code: StellarErrorCode.NETWORK_MISMATCH });

        await expect(
          submitAndPollTx({
            transaction: tx.toXDR(),
            network: targetNetwork,
            server: mockServer,
          }),
        ).rejects.toMatchObject({ code: StellarErrorCode.NETWORK_MISMATCH });

        expect(mockServer.sendTransaction).not.toHaveBeenCalled();
      }
    });

    it('throws TRANSACTION_MALFORMED for malformed base64 XDR before RPC call (#162)', async () => {
      const mockServer = {
        sendTransaction: vi.fn(),
      } as unknown as rpc.Server;

      await expect(
        submitAndPollTx({
          transaction: 'NOT_BASE64_XDR',
          network: 'testnet',
          server: mockServer,
        }),
      ).rejects.toMatchObject({ code: StellarErrorCode.TRANSACTION_MALFORMED });
      expect(mockServer.sendTransaction).not.toHaveBeenCalled();
    });
  });

  describe('Strict StrKey validation in Soroban helpers (#159)', () => {
    it('rejects M... muxed source accounts upfront in buildInvokeContractTx with TRANSACTION_MALFORMED', () => {
      expect(() =>
        buildInvokeContractTx({
          contractId: validContractId,
          method: 'balance',
          source: validMuxedAccount,
          sourceSequence: '5',
          network: 'testnet',
        }),
      ).toThrow(StellarKitError);
      try {
        buildInvokeContractTx({
          contractId: validContractId,
          method: 'balance',
          source: validMuxedAccount,
          sourceSequence: '5',
          network: 'testnet',
        });
      } catch (error) {
        expect(error).toBeInstanceOf(StellarKitError);
        expect((error as StellarKitError).code).toBe(StellarErrorCode.TRANSACTION_MALFORMED);
        expect((error as StellarKitError).message).toContain('source');
      }
    });

    it('fails fast with StellarKitError naming invalid contractId or source before RPC calls', async () => {
      const mockServer = {
        simulateTransaction: vi.fn(),
      } as unknown as rpc.Server;

      await expect(
        readContract({
          contractId: validAccount, // G... instead of C...
          method: 'balance',
          network: 'testnet',
          server: mockServer,
        }),
      ).rejects.toMatchObject({
        code: StellarErrorCode.TRANSACTION_MALFORMED,
        message: expect.stringContaining('contractId'),
      });

      await expect(
        readContract({
          contractId: validContractId,
          method: 'balance',
          source: validContractId, // C... instead of G.../M...
          network: 'testnet',
          server: mockServer,
        }),
      ).rejects.toMatchObject({
        code: StellarErrorCode.TRANSACTION_MALFORMED,
        message: expect.stringContaining('source'),
      });

      expect(mockServer.simulateTransaction).not.toHaveBeenCalled();

      expect(() => jsToScVal('INVALID_ADDR', 'address')).toThrow(StellarKitError);
      expect(jsToScVal(validContractId, 'address').type).toBe('scvAddress');
      expect(jsToScVal(validMuxedAccount, 'address').type).toBe('scvAddress');
    });
  });
});
