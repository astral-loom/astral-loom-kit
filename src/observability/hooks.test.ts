import { describe, it, expect, vi } from 'vitest';
import { Keypair, nativeToScVal, rpc } from '@stellar/stellar-sdk';
import { createHookRegistry, invokeHookSafely, type StellarKitHooks } from './hooks';
import {
  buildInvokeContractTx,
  readContract,
  simulateContractCall,
  submitAndPollTx,
} from '../soroban/helpers';
import { buildAndSignTransaction, buildPayment } from '../transactions/helpers';
import { StellarErrorCode, StellarKitError } from '../errors/mapper';
import type { WalletAdapter } from '../wallets/adapters';

function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const VALID_CONTRACT_ID = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4';
const SOURCE_PUBLIC = Keypair.random().publicKey();
const DEST_PUBLIC = Keypair.random().publicKey();

describe('observability hooks (StellarKitHooks & createHookRegistry)', () => {
  it('fans out events to multiple registered listeners and supports unsubscribe/clear', () => {
    const registry = createHookRegistry();
    expect(registry.hasHooks()).toBe(false);
    expect(registry.size()).toBe(0);

    const onStartA = vi.fn();
    const onStartB = vi.fn();
    const unsubA = registry.register({ onSimulationStart: onStartA });
    registry.register({ onSimulationStart: onStartB });

    expect(registry.hasHooks()).toBe(true);
    expect(registry.size()).toBe(2);

    registry.onSimulationStart?.({ network: 'testnet', timestamp: 12345 });
    expect(onStartA).toHaveBeenCalledTimes(1);
    expect(onStartB).toHaveBeenCalledTimes(1);

    unsubA();
    expect(registry.size()).toBe(1);
    registry.onSimulationStart?.({ network: 'testnet', timestamp: 12346 });
    expect(onStartA).toHaveBeenCalledTimes(1);
    expect(onStartB).toHaveBeenCalledTimes(2);

    registry.clear();
    expect(registry.hasHooks()).toBe(false);
  });

  it('swallows synchronous and asynchronous errors thrown inside user hooks', async () => {
    expect(() =>
      invokeHookSafely(
        () => {
          throw new Error('sync hook boom');
        },
        { ok: true },
      ),
    ).not.toThrow();

    expect(() =>
      invokeHookSafely(
        async () => {
          throw new Error('async hook boom');
        },
        { ok: true },
      ),
    ).not.toThrow();

    // Flush microtasks to verify no unhandled rejection escapes
    await new Promise((resolve) => setTimeout(resolve, 10));
  });

  it('emits simulation start/end with durationMs and network on simulateContractCall and readContract', async () => {
    const onSimulationStart = vi.fn();
    const onSimulationEnd = vi.fn();
    const hooks: StellarKitHooks = { onSimulationStart, onSimulationEnd };

    const mockServer = {
      simulateTransaction: vi.fn().mockResolvedValue({
        id: 'sim-1',
        latestLedger: 100,
        minResourceFee: '1234',
        result: { retval: nativeToScVal(42, { type: 'u32' }) },
      }),
    } as unknown as rpc.Server;

    const value = await readContract<number>({
      contractId: VALID_CONTRACT_ID,
      method: 'get_count',
      network: 'testnet',
      server: mockServer,
      hooks,
    });

    expect(value).toBe(42);
    expect(onSimulationStart).toHaveBeenCalledWith(
      expect.objectContaining({
        network: 'testnet',
        contractId: VALID_CONTRACT_ID,
        method: 'get_count',
      }),
    );
    expect(onSimulationEnd).toHaveBeenCalledWith(
      expect.objectContaining({
        network: 'testnet',
        status: 'success',
        minResourceFee: '1234',
        contractId: VALID_CONTRACT_ID,
        method: 'get_count',
      }),
    );
    const endEvent = getTestItem(onSimulationEnd.mock.calls, 0)[0];
    expect(typeof endEvent.durationMs).toBe('number');
    expect(endEvent.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('never crashes or masks real StellarKitError when user hooks throw', async () => {
    const faultyHooks: StellarKitHooks = {
      onSimulationStart: () => {
        throw new Error('broken start hook');
      },
      onSimulationEnd: () => {
        throw new Error('broken end hook');
      },
      onError: () => {
        throw new Error('broken error hook');
      },
    };

    const tx = buildInvokeContractTx({
      contractId: VALID_CONTRACT_ID,
      method: 'fail_me',
      source: SOURCE_PUBLIC,
      sourceSequence: '1',
      network: 'testnet',
    });

    const failingServer = {
      simulateTransaction: vi.fn().mockResolvedValue({
        id: 'sim-err',
        latestLedger: 100,
        error: 'HostError: budget exceeded',
      }),
    } as unknown as rpc.Server;

    await expect(
      simulateContractCall({
        transaction: tx,
        network: 'testnet',
        server: failingServer,
        hooks: faultyHooks,
      }),
    ).rejects.toMatchObject({
      code: StellarErrorCode.RESOURCE_EXHAUSTED,
    });
  });

  it('emits onTxSubmitted and onTxConfirmed with hash, ledger, and durationMs on submitAndPollTx', async () => {
    const onTxSubmitted = vi.fn();
    const onTxConfirmed = vi.fn();
    const onError = vi.fn();
    const registry = createHookRegistry({ onTxSubmitted, onTxConfirmed, onError });

    const tx = buildInvokeContractTx({
      contractId: VALID_CONTRACT_ID,
      method: 'transfer',
      source: SOURCE_PUBLIC,
      sourceSequence: '1',
      network: 'testnet',
    });

    const mockServer = {
      sendTransaction: vi.fn().mockResolvedValue({ status: 'PENDING', hash: 'abc123hash' }),
      getTransaction: vi.fn().mockResolvedValue({
        status: rpc.Api.GetTransactionStatus.SUCCESS,
        ledger: 999,
        returnValue: nativeToScVal(true, { type: 'bool' }),
      }),
    } as unknown as rpc.Server;

    const result = await submitAndPollTx<boolean>({
      transaction: tx,
      network: 'testnet',
      server: mockServer,
      pollIntervalMs: 0,
      hooks: registry,
    });

    expect(result.hash).toBe('abc123hash');
    expect(result.decodedResult).toBe(true);
    expect(onTxSubmitted).toHaveBeenCalledWith(
      expect.objectContaining({ network: 'testnet', hash: 'abc123hash' }),
    );
    expect(onTxConfirmed).toHaveBeenCalledWith(
      expect.objectContaining({
        network: 'testnet',
        hash: 'abc123hash',
        ledger: 999,
        status: 'SUCCESS',
      }),
    );
    expect(onError).not.toHaveBeenCalled();
  });

  it('emits onError from buildAndSignTransaction when wallet rejects', async () => {
    const onError = vi.fn();
    const rejectingAdapter: WalletAdapter = {
      isConnected: async () => true,
      connect: async () => SOURCE_PUBLIC,
      getPublicKey: async () => SOURCE_PUBLIC,
      signTransaction: async () => {
        throw new Error('User rejected the signing request');
      },
    };

    await expect(
      buildAndSignTransaction({
        network: 'testnet',
        adapter: rejectingAdapter,
        hooks: { onError },
        build: () =>
          buildPayment({
            source: SOURCE_PUBLIC,
            sourceSequence: '1',
            destination: DEST_PUBLIC,
            assetCode: 'XLM',
            amount: '10',
            network: 'testnet',
          }),
      }),
    ).rejects.toBeInstanceOf(StellarKitError);

    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({
        network: 'testnet',
        operation: 'buildAndSignTransaction',
        error: expect.objectContaining({ code: StellarErrorCode.USER_REJECTED }),
      }),
    );
  });

  it('handles missing hooks on an empty registry and forwards every lifecycle event', () => {
    expect(() => invokeHookSafely(undefined, { ok: true })).not.toThrow();

    const empty = createHookRegistry();
    const sampleError = new StellarKitError(StellarErrorCode.UNKNOWN_ERROR, 'failure');
    expect(() => {
      empty.onSimulationStart!({ network: 'testnet', timestamp: 1 });
      empty.onSimulationEnd!({ network: 'testnet', status: 'success', durationMs: 1 });
      empty.onTxSubmitted!({ network: 'testnet', hash: 'h', timestamp: 1 });
      empty.onTxConfirmed!({ network: 'testnet', hash: 'h', durationMs: 1, status: 'SUCCESS' });
      empty.onError!({ operation: 'op', error: sampleError });
    }).not.toThrow();

    const onSimulationEnd = vi.fn();
    const onError = vi.fn();
    const registry = createHookRegistry({ onSimulationEnd, onError });

    registry.onSimulationEnd!({ network: 'testnet', status: 'restore', durationMs: 12 });
    expect(onSimulationEnd).toHaveBeenCalledWith({
      network: 'testnet',
      status: 'restore',
      durationMs: 12,
    });

    registry.onError!({ operation: 'op', error: sampleError });
    expect(onError).toHaveBeenCalledWith({ operation: 'op', error: sampleError });
  });
});
