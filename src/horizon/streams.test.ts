import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';
import {
  HorizonLedgerRecord,
  HorizonPaymentRecord,
  calculateReconnectDelay,
  HorizonStreamServerLike,
  NormalizedLedger,
  StreamCallbacks,
  streamAccountPayments,
  streamLedgers,
} from './streams';

function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const VALID_PUBLIC_KEY = Keypair.random().publicKey();

interface MockStreamHandle<TRecord> {
  cursor: string;
  callbacks: StreamCallbacks<TRecord>;
  close: ReturnType<typeof vi.fn>;
}

function createMockHorizonServer() {
  const paymentStreams: MockStreamHandle<HorizonPaymentRecord>[] = [];
  const ledgerStreams: MockStreamHandle<HorizonLedgerRecord>[] = [];
  const forAccountSpy = vi.fn();

  const server: HorizonStreamServerLike = {
    payments: () => ({
      forAccount: (pk: string) => {
        forAccountSpy(pk);
        let activeCursor = 'now';
        const builder = {
          cursor: (c: string) => {
            activeCursor = c;
            return builder;
          },
          stream: (callbacks: StreamCallbacks<HorizonPaymentRecord>) => {
            const close = vi.fn();
            paymentStreams.push({ cursor: activeCursor, callbacks, close });
            return close;
          },
        };
        return builder;
      },
    }),
    ledgers: () => {
      let activeCursor = 'now';
      const builder = {
        cursor: (c: string) => {
          activeCursor = c;
          return builder;
        },
        stream: (callbacks: StreamCallbacks<HorizonLedgerRecord>) => {
          const close = vi.fn();
          ledgerStreams.push({ cursor: activeCursor, callbacks, close });
          return close;
        },
      };
      return builder;
    },
  };

  return { server, paymentStreams, ledgerStreams, forAccountSpy };
}

describe('streamAccountPayments', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('streams payments, resumes from last paging_token without duplicating, and backs off exponentially', () => {
    const { server, paymentStreams, forAccountSpy } = createMockHorizonServer();
    const received: HorizonPaymentRecord[] = [];
    const errors: StellarKitError[] = [];

    const unsubscribe = streamAccountPayments({
      publicKey: VALID_PUBLIC_KEY,
      network: 'testnet',
      cursor: '100',
      onPayment: (p) => received.push(p),
      onError: (e) => errors.push(e),
      baseReconnectDelayMs: 500,
      maxReconnectDelayMs: 2000,
      maxReconnectAttempts: 5,
      random: () => 0.999999,
      server,
    });

    expect(forAccountSpy).toHaveBeenCalledWith(VALID_PUBLIC_KEY);
    expect(paymentStreams).toHaveLength(1);
    expect(getTestItem(paymentStreams, 0).cursor).toBe('100');

    // Emit first payment
    const p1: HorizonPaymentRecord = {
      id: '1',
      paging_token: '101',
      type: 'payment',
      created_at: '2026-01-01T00:00:00Z',
      transaction_hash: 'tx1',
      amount: '10.0000000',
    };
    getTestItem(paymentStreams, 0).callbacks.onmessage(p1);
    expect(received).toEqual([p1]);

    // Simulate transient disconnect -> 1st reconnect after 500ms
    getTestItem(paymentStreams, 0).callbacks.onerror(new Error('EventSource disconnected'));
    expect(getTestItem(paymentStreams, 0).close).toHaveBeenCalledTimes(1);
    expect(errors).toHaveLength(1);
    expect(getTestItem(errors, 0)).toBeInstanceOf(StellarKitError);

    vi.advanceTimersByTime(499);
    expect(paymentStreams).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(paymentStreams).toHaveLength(2);
    expect(getTestItem(paymentStreams, 1).cursor).toBe('101');

    // Simulate Horizon replaying token '101' on reconnect -> must be deduplicated
    getTestItem(paymentStreams, 1).callbacks.onmessage(p1);
    expect(received).toHaveLength(1);

    // Emit next payment '102' -> resets backoff
    const p2: HorizonPaymentRecord = {
      id: '2',
      paging_token: '102',
      type: 'payment',
      created_at: '2026-01-01T00:00:05Z',
      transaction_hash: 'tx2',
      amount: '25.0000000',
    };
    getTestItem(paymentStreams, 1).callbacks.onmessage(p2);
    expect(received).toEqual([p1, p2]);

    // Consecutive errors verify exponential backoff: 500ms -> 1000ms -> 2000ms (capped)
    getTestItem(paymentStreams, 1).callbacks.onerror(new Error('drop 1'));
    vi.advanceTimersByTime(500);
    expect(paymentStreams).toHaveLength(3);
    expect(getTestItem(paymentStreams, 2).cursor).toBe('102');

    getTestItem(paymentStreams, 2).callbacks.onerror(new Error('drop 2'));
    vi.advanceTimersByTime(999);
    expect(paymentStreams).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(paymentStreams).toHaveLength(4);

    getTestItem(paymentStreams, 3).callbacks.onerror(new Error('drop 3'));
    vi.advanceTimersByTime(1999);
    expect(paymentStreams).toHaveLength(4);
    vi.advanceTimersByTime(1);
    expect(paymentStreams).toHaveLength(5);

    // Unsubscribe closes active stream and prevents further reconnects
    unsubscribe();
    expect(getTestItem(paymentStreams, 4).close).toHaveBeenCalledTimes(1);
    getTestItem(paymentStreams, 4).callbacks.onerror(new Error('after close'));
    vi.advanceTimersByTime(10_000);
    expect(paymentStreams).toHaveLength(5);
  });

  it('stops reconnecting immediately when AbortSignal aborts', () => {
    const { server, paymentStreams } = createMockHorizonServer();
    const controller = new AbortController();

    streamAccountPayments({
      publicKey: VALID_PUBLIC_KEY,
      network: 'testnet',
      onPayment: () => {},
      signal: controller.signal,
      baseReconnectDelayMs: 1000,
      random: () => 0.999999,
      server,
    });

    expect(paymentStreams).toHaveLength(1);
    getTestItem(paymentStreams, 0).callbacks.onerror(new Error('transient'));
    expect(getTestItem(paymentStreams, 0).close).toHaveBeenCalledTimes(1);

    // Abort while reconnect timer is pending
    controller.abort();
    vi.advanceTimersByTime(5000);
    expect(paymentStreams).toHaveLength(1);
  });

  it('does not open a stream when AbortSignal is already aborted', () => {
    const { server, paymentStreams } = createMockHorizonServer();
    const controller = new AbortController();
    controller.abort();

    const unsubscribe = streamAccountPayments({
      publicKey: VALID_PUBLIC_KEY,
      network: 'testnet',
      onPayment: () => {},
      signal: controller.signal,
      server,
    });

    expect(paymentStreams).toHaveLength(0);
    expect(() => unsubscribe()).not.toThrow();
  });

  it('throws StellarKitError for an invalid Stellar public key', () => {
    const { server } = createMockHorizonServer();
    expect(() =>
      streamAccountPayments({
        publicKey: 'NOT_A_VALID_KEY',
        network: 'testnet',
        onPayment: () => {},
        server,
      }),
    ).toThrow(StellarKitError);

    try {
      streamAccountPayments({
        publicKey: 'NOT_A_VALID_KEY',
        network: 'testnet',
        onPayment: () => {},
        server,
      });
    } catch (err) {
      expect(err).toBeInstanceOf(StellarKitError);
      expect((err as StellarKitError).code).toBe(StellarErrorCode.TRANSACTION_MALFORMED);
    }
  });
});

describe('streamLedgers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('normalizes Horizon ledger records and resumes from last paging_token', () => {
    const { server, ledgerStreams } = createMockHorizonServer();
    const ledgers: NormalizedLedger[] = [];
    const errors: StellarKitError[] = [];

    const unsubscribe = streamLedgers({
      network: 'testnet',
      onLedger: (l) => ledgers.push(l),
      onError: (e) => errors.push(e),
      baseReconnectDelayMs: 250,
      random: () => 0.999999,
      server,
    });

    expect(ledgerStreams).toHaveLength(1);
    expect(getTestItem(ledgerStreams, 0).cursor).toBe('now');

    getTestItem(ledgerStreams, 0).callbacks.onmessage({
      id: 'l-1',
      paging_token: '5000000000',
      sequence: 500000,
      hash: 'abc123',
      closed_at: '2026-06-01T12:00:00Z',
      successful_transaction_count: 18,
      failed_transaction_count: 2,
      operation_count: 42,
      base_fee_in_stroops: 100,
      protocol_version: 22,
    });

    expect(ledgers).toEqual([
      {
        sequence: 500000,
        hash: 'abc123',
        closedAt: '2026-06-01T12:00:00Z',
        successfulTxCount: 18,
        failedTxCount: 2,
        operationCount: 42,
        baseFeeInStroops: 100,
        protocolVersion: 22,
      },
    ]);

    // Trigger error and verify mapped error + cursor resume
    getTestItem(ledgerStreams, 0).callbacks.onerror({ message: 'Stream timeout' });
    expect(errors).toHaveLength(1);
    expect(getTestItem(errors, 0)).toBeInstanceOf(StellarKitError);

    vi.advanceTimersByTime(250);
    expect(ledgerStreams).toHaveLength(2);
    expect(getTestItem(ledgerStreams, 1).cursor).toBe('5000000000');

    unsubscribe();
    expect(getTestItem(ledgerStreams, 1).close).toHaveBeenCalledTimes(1);
  });

  it('maps invalid network configuration errors through mapStellarError', () => {
    expect(() =>
      streamLedgers({
        network: 'invalid-net' as 'testnet',
        onLedger: () => {},
      }),
    ).toThrow(StellarKitError);
  });
});

describe('calculateReconnectDelay', () => {
  it('preserves exact exponential delays when no random source is supplied', () => {
    expect(calculateReconnectDelay(0, 500, 2000)).toBe(500);
    expect(calculateReconnectDelay(2, 500, 2000)).toBe(2000);
    expect(calculateReconnectDelay(5, 500, 2000)).toBe(2000);
  });

  it('calculates deterministic equal-jitter delays', () => {
    expect(calculateReconnectDelay(0, 500, 2000, () => 0)).toBe(250);
    expect(calculateReconnectDelay(0, 500, 2000, () => 0.5)).toBe(375);
    expect(calculateReconnectDelay(0, 500, 2000, () => 0.999999)).toBe(500);
  });

  it('caps exponential delays before applying jitter', () => {
    expect(calculateReconnectDelay(5, 500, 2000, () => 0.999999)).toBe(2000);
    expect(calculateReconnectDelay(5, 500, 2000, () => 0)).toBe(1000);
  });

  it('rejects random values outside the supported range', () => {
    expect(() => calculateReconnectDelay(0, 500, 2000, () => -0.1)).toThrow(RangeError);
    expect(() => calculateReconnectDelay(0, 500, 2000, () => 1)).toThrow(RangeError);
  });

  it('rejects invalid attempt and delay inputs', () => {
    expect(() => calculateReconnectDelay(-1, 500, 2000, () => 0.5)).toThrow(RangeError);
    expect(() => calculateReconnectDelay(1.5, 500, 2000, () => 0.5)).toThrow(RangeError);
    expect(() => calculateReconnectDelay(0, -1, 2000, () => 0.5)).toThrow(RangeError);
    expect(() => calculateReconnectDelay(0, 500, Number.POSITIVE_INFINITY, () => 0.5)).toThrow(
      RangeError,
    );
  });
});
