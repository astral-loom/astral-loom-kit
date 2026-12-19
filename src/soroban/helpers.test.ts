import { describe, it, expect, vi } from 'vitest';
import {
  Account,
  Address,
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
  buildRestoreFootprintTx,
} from './helpers';
import { LoomRequestCache } from '../network';
import { StellarErrorCode, StellarKitError } from '../errors';

function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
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
      expect(getTestItem(tx.operations, 0).type).toBe('invokeHostFunction');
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

  describe('buildRestoreFootprintTx', () => {
    const restorePreamble = {
      minResourceFee: '500',
      transactionData: new SorobanDataBuilder().setResources(1000, 100, 100).setReadWrite([
        xdr.LedgerKey.contractData(
          new xdr.LedgerKeyContractData({
            contract: new Address(validContractId).toScAddress(),
            key: xdr.ScVal.scvLedgerKeyContractInstance(),
            durability: xdr.ContractDataDurability.persistent,
          }),
        ),
      ]),
    };

    it('builds a valid restoreFootprint transaction with soroban data and min resource fee', () => {
      const tx = buildRestoreFootprintTx({
        source: validAccount,
        sourceSequence: '10',
        network: 'testnet',
        restorePreamble,
      });

      expect(tx.operations).toHaveLength(1);
      expect(getTestItem(tx.operations, 0).type).toBe('restoreFootprint');
      expect(tx.fee).toBe('500');
      expect(tx.toEnvelope()).toBeDefined();
    });

    it('uses the larger of custom fee and restore minResourceFee and respects timeout', () => {
      const tx = buildRestoreFootprintTx({
        source: validAccount,
        sourceSequence: '10',
        network: 'testnet',
        restorePreamble,
        fee: '1200',
        timeout: 300,
      });
      expect(tx.fee).toBe('1200');
      expect(tx.timeBounds?.maxTime).toBeDefined();
    });

    it('throws on invalid network or missing restorePreamble', () => {
      expect(() =>
        buildRestoreFootprintTx({
          source: validAccount,
          sourceSequence: '10',
          network: 'badnet' as never,
          restorePreamble,
        }),
      ).toThrow();

      try {
        buildRestoreFootprintTx({
          source: validAccount,
          sourceSequence: '10',
          network: 'testnet',
          restorePreamble: undefined as never,
        });
      } catch (error) {
        expect(error).toBeInstanceOf(StellarKitError);
        expect((error as StellarKitError).code).toBe(StellarErrorCode.INVALID_INPUT);
      }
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

import { SorobanDataBuilder } from '@stellar/stellar-sdk';
import {
  buildExtendFootprintTtlTx,
  prepareExtendFootprintTtlTx,
  prepareAndRestoreContractTx,
} from './helpers';

function successSimulation(value = 1) {
  return {
    id: 'sim',
    latestLedger: 100,
    minResourceFee: '100',
    transactionData: new SorobanDataBuilder().setResourceFee('100').build().toXdr('base64'),
    results: [{ auth: [], xdr: jsToScVal(value, 'u32').toXDR('base64') }],
  };
}

function restoreSimulation() {
  return {
    id: 'sim',
    latestLedger: 100,
    minResourceFee: '100',
    transactionData: new SorobanDataBuilder().setResourceFee('100').build().toXdr('base64'),
    restorePreamble: {
      minResourceFee: '500',
      transactionData: new SorobanDataBuilder().setResourceFee('500').build().toXdr('base64'),
    },
  };
}

describe('extendFootprintTtl helpers', () => {
  it('builds transactions for instance, persistent, and code entries', () => {
    const tx = buildExtendFootprintTtlTx({
      source: validAccount,
      sourceSequence: '10',
      network: 'testnet',
      extendTo: 500,
      entries: [
        { contractId: validContractId, durability: 'instance' },
        {
          contractId: validContractId,
          durability: 'persistent',
          key: jsToScVal('balance', 'symbol'),
        },
        {
          contractId: validContractId,
          durability: 'code',
          wasmHash: 'ab'.repeat(32),
        },
      ],
    });

    expect(tx).toBeInstanceOf(Transaction);
    expect(tx.operations).toHaveLength(1);
    expect(tx.operations[0]?.type).toBe('extendFootprintTtl');
    expect((tx.operations[0] as unknown as { extendTo: number }).extendTo).toBe(500);
  });

  it('validates positive extendTo and non-empty ledger keys', () => {
    const base = {
      source: validAccount,
      sourceSequence: '10',
      network: 'testnet' as const,
      entries: [{ contractId: validContractId, durability: 'instance' as const }],
    };
    expect(() => buildExtendFootprintTtlTx({ ...base, extendTo: 0 })).toThrow(StellarKitError);
    expect(() => buildExtendFootprintTtlTx({ ...base, extendTo: 10, entries: [] })).toThrow(
      StellarKitError,
    );
    expect(() =>
      buildExtendFootprintTtlTx({
        ...base,
        extendTo: 10,
        entries: [{ contractId: validContractId, durability: 'persistent' }],
      }),
    ).toThrow(StellarKitError);
    expect(() =>
      buildExtendFootprintTtlTx({
        ...base,
        extendTo: 10,
        entries: [{ contractId: validContractId, durability: 'code', wasmHash: 'bad' }],
      }),
    ).toThrow(StellarKitError);
  });

  it('simulates and assembles resource fees in prepareExtendFootprintTtlTx', async () => {
    const server = {
      simulateTransaction: vi.fn().mockResolvedValue(successSimulation()),
    } as unknown as rpc.Server;

    const tx = await prepareExtendFootprintTtlTx({
      source: validAccount,
      sourceSequence: '10',
      network: 'testnet',
      extendTo: 500,
      entries: [{ contractId: validContractId, durability: 'instance' }],
      server,
    });

    expect(tx).toBeInstanceOf(Transaction);
    expect(tx.operations[0]?.type).toBe('extendFootprintTtl');
    expect(BigInt(tx.fee)).toBeGreaterThan(0n);
  });

  it('maps simulation errors to StellarKitError', async () => {
    const server = {
      simulateTransaction: vi
        .fn()
        .mockResolvedValue({ id: 'e', latestLedger: 1, error: 'HostError: Error(Contract, #4)' }),
    } as unknown as rpc.Server;

    await expect(
      prepareExtendFootprintTtlTx({
        source: validAccount,
        sourceSequence: '10',
        network: 'testnet',
        extendTo: 500,
        entries: [{ contractId: validContractId, durability: 'instance' }],
        server,
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.SIMULATION_FAILED });
  });
});

describe('prepareAndRestoreContractTx', () => {
  const baseParams = {
    contractId: validContractId,
    method: 'increment',
    source: validAccount,
    sourceSequence: '10',
    network: 'testnet' as const,
    pollIntervalMs: 0,
    maxPollAttempts: 2,
  };

  it('returns restored: false when initial simulation succeeds', async () => {
    const server = {
      simulateTransaction: vi.fn().mockResolvedValue(successSimulation()),
    } as unknown as rpc.Server;
    const onRestoreRequired = vi.fn();

    const result = await prepareAndRestoreContractTx({
      ...baseParams,
      server,
      onRestoreRequired,
    });

    expect(result.restored).toBe(false);
    expect(result.restoreReceipt).toBeUndefined();
    expect(result.preparedTx).toBeInstanceOf(Transaction);
    expect(onRestoreRequired).not.toHaveBeenCalled();
  });

  it('restores archived state, polls confirmation, refreshes sequence, and retries prepare', async () => {
    const simulate = vi
      .fn()
      .mockResolvedValueOnce(restoreSimulation())
      .mockResolvedValueOnce(successSimulation());
    const sequenceNumbers = ['10', '11'];
    const server = {
      simulateTransaction: simulate,
      getAccount: vi.fn(async () => ({
        sequenceNumber: () => sequenceNumbers.shift() ?? '11',
      })),
      sendTransaction: vi.fn().mockResolvedValue({ status: 'PENDING', hash: 'restore-hash' }),
      getTransaction: vi.fn().mockResolvedValue({
        status: rpc.Api.GetTransactionStatus.SUCCESS,
        ledger: 1234,
      }),
    } as unknown as rpc.Server;

    let restoreTxArg: Transaction | undefined;
    const onRestoreRequired = vi.fn(async (restoreTx: Transaction) => {
      restoreTxArg = restoreTx;
      return restoreTx.toXDR();
    });

    const result = await prepareAndRestoreContractTx({
      ...baseParams,
      server,
      onRestoreRequired,
    });

    expect(result.restored).toBe(true);
    expect(result.restoreReceipt?.hash).toBe('restore-hash');
    expect(result.preparedTx).toBeInstanceOf(Transaction);
    expect(restoreTxArg?.operations[0]?.type).toBe('restoreFootprint');
    expect(onRestoreRequired).toHaveBeenCalledTimes(1);
    expect(simulate).toHaveBeenCalledTimes(2);
  });

  it('propagates user rejection during restore signing as USER_REJECTED', async () => {
    const server = {
      simulateTransaction: vi.fn().mockResolvedValue(restoreSimulation()),
      getAccount: vi.fn(async () => ({ sequenceNumber: () => '10' })),
    } as unknown as rpc.Server;

    await expect(
      prepareAndRestoreContractTx({
        ...baseParams,
        server,
        onRestoreRequired: async () => {
          throw new Error('User rejected the request');
        },
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.USER_REJECTED });
  });

  it('throws RESTORE_REQUIRED when a second restoration is still required', async () => {
    const server = {
      simulateTransaction: vi.fn().mockResolvedValue(restoreSimulation()),
      getAccount: vi.fn(async () => ({ sequenceNumber: () => '11' })),
      sendTransaction: vi.fn().mockResolvedValue({ status: 'PENDING', hash: 'h' }),
      getTransaction: vi.fn().mockResolvedValue({
        status: rpc.Api.GetTransactionStatus.SUCCESS,
        ledger: 10,
      }),
    } as unknown as rpc.Server;

    await expect(
      prepareAndRestoreContractTx({
        ...baseParams,
        server,
        onRestoreRequired: async (tx: Transaction) => tx.toXDR(),
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.RESTORE_REQUIRED });
  });
});
