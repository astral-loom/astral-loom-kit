import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Horizon, Keypair, rpc, Transaction } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';
import { createManagedAbortContext } from '../network/abort';
import { submitClassicTxWithRetry } from '../horizon/submit';
import {
  HorizonLedgerRecord,
  HorizonPaymentRecord,
  HorizonStreamServerLike,
  StreamCallbacks,
  streamAccountPayments,
  streamLedgers,
} from '../horizon/streams';
import { buildInvokeContractTx, submitAndPollTx } from '../soroban/helpers';


function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const publicKey = Keypair.random().publicKey();
const contractId = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
const source = Keypair.random().publicKey();

function createSorobanTransaction(): Transaction {
  return buildInvokeContractTx({
    contractId,
    method: 'ping',
    source,
    sourceSequence: '1',
    network: 'testnet',
  });
}

function createHorizonTransaction(): Transaction {
  return { hash: () => Buffer.alloc(32, 7) } as unknown as Transaction;
}

interface StreamHandle<T> {
  callbacks: StreamCallbacks<T>;
  close: ReturnType<typeof vi.fn>;
}

function createStreamServer() {
  const payments: StreamHandle<HorizonPaymentRecord>[] = [];
  const ledgers: StreamHandle<HorizonLedgerRecord>[] = [];
  const server: HorizonStreamServerLike = {
    payments: () => ({
      forAccount: () => {
        const builder = {
          cursor: (_cursor: string) => builder,
          stream: (callbacks: StreamCallbacks<HorizonPaymentRecord>) => {
            const close = vi.fn();
            payments.push({ callbacks, close });
            return close;
          },
        };
        return builder;
      },
    }),
    ledgers: () => {
      const builder = {
        cursor: (_cursor: string) => builder,
        stream: (callbacks: StreamCallbacks<HorizonLedgerRecord>) => {
          const close = vi.fn();
          ledgers.push({ callbacks, close });
          return close;
        },
      };
      return builder;
    },
  };
  return { server, payments, ledgers };
}

describe('resource cleanup regressions', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    const pendingTimers = vi.getTimerCount();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
    expect(pendingTimers).toBe(0);
  });

  describe('managed abort context', () => {
    it('validates timeout before attaching an external abort listener', () => {
      const controller = new AbortController();
      const addSpy = vi.spyOn(controller.signal, 'addEventListener');

      expect(() =>
        createManagedAbortContext({ signal: controller.signal, timeoutMs: Number.NaN }),
      ).toThrowError(StellarKitError);

      expect(addSpy).not.toHaveBeenCalled();
    });

    it('removes the race abort listener when cancellation wins', async () => {
      const controller = new AbortController();
      const context = createManagedAbortContext({ signal: controller.signal });
      const removeSpy = vi.spyOn(context.signal, 'removeEventListener');
      const pending = context.race(new Promise<void>(() => {}));

      controller.abort(new Error('cancelled'));

      await expect(pending).rejects.toMatchObject({ code: StellarErrorCode.ABORTED });
      expect(removeSpy).toHaveBeenCalledWith('abort', expect.any(Function));
      context.cleanup();
    });

    it('removes the sleep abort listener after its timer resolves', async () => {
      const context = createManagedAbortContext();
      const removeSpy = vi.spyOn(context.signal, 'removeEventListener');
      const pending = context.sleep(50);

      await vi.advanceTimersByTimeAsync(50);
      await pending;

      expect(removeSpy).toHaveBeenCalledWith('abort', expect.any(Function));
      context.cleanup();
    });
  });

  describe('submitAndPollTx', () => {
    it('leaves no timer after successful confirmation', async () => {
      const server = {
        sendTransaction: vi.fn().mockResolvedValue({ status: 'PENDING', hash: 'success-hash' }),
        getTransaction: vi.fn().mockResolvedValue({
          status: rpc.Api.GetTransactionStatus.SUCCESS,
          ledger: 100,
        }),
      } as unknown as rpc.Server;

      await expect(
        submitAndPollTx({
          transaction: createSorobanTransaction(),
          network: 'testnet',
          server,
        }),
      ).resolves.toMatchObject({ hash: 'success-hash', status: 'SUCCESS' });

      expect(vi.getTimerCount()).toBe(0);
    });

    it('leaves no timer when submission or polling fails', async () => {
      const rejectedSubmission = {
        sendTransaction: vi.fn().mockResolvedValue({ status: 'ERROR', hash: 'rejected' }),
      } as unknown as rpc.Server;

      await expect(
        submitAndPollTx({
          transaction: createSorobanTransaction(),
          network: 'testnet',
          server: rejectedSubmission,
        }),
      ).rejects.toBeInstanceOf(StellarKitError);
      expect(vi.getTimerCount()).toBe(0);

      const rejectedPoll = {
        sendTransaction: vi.fn().mockResolvedValue({ status: 'PENDING', hash: 'poll-error' }),
        getTransaction: vi.fn().mockRejectedValue(new Error('RPC unavailable')),
      } as unknown as rpc.Server;

      await expect(
        submitAndPollTx({
          transaction: createSorobanTransaction(),
          network: 'testnet',
          server: rejectedPoll,
        }),
      ).rejects.toBeInstanceOf(StellarKitError);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('clears the polling sleep when AbortSignal cancels an in-flight poll cycle', async () => {
      const controller = new AbortController();
      const server = {
        sendTransaction: vi.fn().mockResolvedValue({ status: 'PENDING', hash: 'abort-hash' }),
        getTransaction: vi.fn().mockResolvedValue({
          status: rpc.Api.GetTransactionStatus.NOT_FOUND,
        }),
      } as unknown as rpc.Server;

      const pending = submitAndPollTx({
        transaction: createSorobanTransaction(),
        network: 'testnet',
        server,
        pollIntervalMs: 60_000,
        signal: controller.signal,
      });

      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(1);
      controller.abort(new Error('unmounted'));

      await expect(pending).rejects.toMatchObject({ code: StellarErrorCode.ABORTED });
      expect(vi.getTimerCount()).toBe(0);
    });

    it('clears the timeout handle after timeout rejection', async () => {
      const server = {
        sendTransaction: vi.fn().mockResolvedValue({ status: 'PENDING', hash: 'timeout-hash' }),
        getTransaction: vi.fn().mockReturnValue(new Promise(() => {})),
      } as unknown as rpc.Server;

      const pending = submitAndPollTx({
        transaction: createSorobanTransaction(),
        network: 'testnet',
        server,
        timeoutMs: 25,
      });

      const assertion = expect(pending).rejects.toMatchObject({
        code: StellarErrorCode.NETWORK_TIMEOUT,
      });
      await vi.advanceTimersByTimeAsync(25);
      await assertion;
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('submitClassicTxWithRetry', () => {
    it('clears the retry sleep when AbortSignal cancels hash polling', async () => {
      const controller = new AbortController();
      const server = {
        submitTransaction: vi.fn().mockRejectedValue({ response: { status: 504 } }),
        transactions: () => ({
          transaction: () => ({
            call: vi.fn().mockRejectedValue({ response: { status: 404 } }),
          }),
        }),
      } as unknown as Horizon.Server;

      const pending = submitClassicTxWithRetry({
        transaction: createHorizonTransaction(),
        network: 'testnet',
        server,
        pollIntervalMs: 60_000,
        maxPollAttempts: 3,
        signal: controller.signal,
      });

      await vi.advanceTimersByTimeAsync(0);
      expect(vi.getTimerCount()).toBe(1);
      controller.abort();

      await expect(pending).rejects.toBeInstanceOf(StellarKitError);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe('Horizon streams', () => {
    it('clears reconnect timers on unsubscribe and AbortSignal cancellation', () => {
      const first = createStreamServer();
      const controller = new AbortController();
      const unsubscribe = streamAccountPayments({
        publicKey,
        network: 'testnet',
        onPayment: () => {},
        signal: controller.signal,
        baseReconnectDelayMs: 60_000,
        server: first.server,
      });

      getTestItem(first.payments, 0).callbacks.onerror(new Error('disconnect'));
      expect(vi.getTimerCount()).toBe(1);
      unsubscribe();
      expect(getTestItem(first.payments, 0).close).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);

      const second = createStreamServer();
      const abortController = new AbortController();
      streamLedgers({
        network: 'testnet',
        onLedger: () => {},
        signal: abortController.signal,
        baseReconnectDelayMs: 60_000,
        server: second.server,
      });

      getTestItem(second.ledgers, 0).callbacks.onerror(new Error('disconnect'));
      expect(vi.getTimerCount()).toBe(1);
      abortController.abort();
      expect(getTestItem(second.ledgers, 0).close).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('removes the AbortSignal listener even if transport close throws', () => {
      const { server, payments } = createStreamServer();
      const controller = new AbortController();
      const removeSpy = vi.spyOn(controller.signal, 'removeEventListener');
      const closeError = new Error('transport close failed');
      const unsubscribe = streamAccountPayments({
        publicKey,
        network: 'testnet',
        onPayment: () => {},
        signal: controller.signal,
        server,
      });

      getTestItem(payments, 0).close.mockImplementation(() => {
        throw closeError;
      });

      expect(unsubscribe).toThrow(closeError);
      expect(removeSpy).toHaveBeenCalledWith('abort', expect.any(Function));
      expect(vi.getTimerCount()).toBe(0);
    });

    it('releases all abort listeners across 100 subscribe/unsubscribe cycles', () => {
      let added = 0;
      let removed = 0;

      for (let index = 0; index < 100; index += 1) {
        const { server, payments } = createStreamServer();
        const controller = new AbortController();
        const addSpy = vi.spyOn(controller.signal, 'addEventListener');
        const removeSpy = vi.spyOn(controller.signal, 'removeEventListener');

        const unsubscribe = streamAccountPayments({
          publicKey,
          network: 'testnet',
          onPayment: () => {},
          signal: controller.signal,
          baseReconnectDelayMs: 60_000,
          server,
        });

        getTestItem(payments, 0).callbacks.onerror(new Error('disconnect'));
        unsubscribe();
        added += addSpy.mock.calls.filter(([type]) => type === 'abort').length;
        removed += removeSpy.mock.calls.filter(([type]) => type === 'abort').length;
      }

      expect(added).toBe(100);
      expect(removed).toBe(100);
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
