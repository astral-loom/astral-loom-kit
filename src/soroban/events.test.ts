import { afterEach, describe, expect, it, vi } from 'vitest';
import { Contract, nativeToScVal, rpc } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';
import { decodeContractEvent, subscribeContractEvents } from './events';


function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const CONTRACT_ID = 'CA3D5KRYM6CB7OWQ6TWYRR3Z4T7GNZLKERYNZGGA5SOAOPIFY6YQGAXE';

function makeRawEvent(id: string, value = 42): rpc.Api.EventResponse {
  return {
    id,
    type: 'contract',
    ledger: 100,
    ledgerClosedAt: '2026-12-17T00:00:00Z',
    transactionIndex: 0,
    operationIndex: 0,
    txHash: `tx-${id}`,
    contractId: new Contract(CONTRACT_ID),
    topic: [nativeToScVal('swap', { type: 'symbol' })],
    value: nativeToScVal(value, { type: 'i128' }),
  } as unknown as rpc.Api.EventResponse;
}

function makeResponse(ids: string[], cursor: string, latestLedger = 101) {
  return {
    events: ids.map((id) => makeRawEvent(id)),
    cursor,
    latestLedger,
    oldestLedger: 1,
    latestLedgerCloseTime: '2026-12-17T00:00:00Z',
    oldestLedgerCloseTime: '2026-12-16T00:00:00Z',
  } as unknown as rpc.Api.GetEventsResponse;
}

function createServerMock() {
  return {
    getEvents: vi.fn(),
    getLatestLedger: vi.fn().mockResolvedValue({ sequence: 10 }),
  };
}

describe('decodeContractEvent', () => {
  it('decodes topic and value ScVals into native values', () => {
    const decoded = decodeContractEvent(makeRawEvent('ev-1', 99));
    expect(decoded.id).toBe('ev-1');
    expect(decoded.contractId).toBe(CONTRACT_ID);
    expect(decoded.topic).toEqual(['swap']);
    expect(decoded.value).toBe(99n);
    expect(decoded.raw.id).toBe('ev-1');
  });

  it('maps decode failures to StellarKitError', () => {
    const badEvent = makeRawEvent('ev-bad');
    (badEvent as unknown as { value: unknown }).value = null;
    expect(() => decodeContractEvent(badEvent)).toThrow(StellarKitError);
  });
});

describe('subscribeContractEvents', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('polls from the latest ledger and switches to cursor pagination', async () => {
    vi.useFakeTimers();
    const server = createServerMock();
    server.getLatestLedger.mockResolvedValue({ sequence: 500 });
    server.getEvents
      .mockResolvedValueOnce(makeResponse(['ev-1'], 'cursor-1', 501))
      .mockResolvedValueOnce(makeResponse(['ev-2'], 'cursor-2', 502));
    const onEvent = vi.fn();

    const subscription = subscribeContractEvents({
      network: 'testnet',
      contractIds: [CONTRACT_ID],
      server: server as unknown as rpc.Server,
      pollIntervalMs: 100,
      onEvent,
    });

    await vi.advanceTimersByTimeAsync(1);
    expect(server.getEvents).toHaveBeenNthCalledWith(1, {
      filters: [{ type: 'contract', contractIds: [CONTRACT_ID] }],
      startLedger: 500,
      limit: 100,
    });
    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(subscription.getCursor()).toBe('cursor-1');

    await vi.advanceTimersByTimeAsync(100);
    expect(server.getEvents).toHaveBeenNthCalledWith(2, {
      filters: [{ type: 'contract', contractIds: [CONTRACT_ID] }],
      cursor: 'cursor-1',
      limit: 100,
    });
    expect(onEvent).toHaveBeenCalledTimes(2);

    subscription.unsubscribe();
  });

  it('uses a provided cursor, filters, and limit without resolving the latest ledger', async () => {
    vi.useFakeTimers();
    const server = createServerMock();
    server.getEvents.mockResolvedValueOnce(makeResponse(['ev-1'], 'cursor-9'));
    const filters = [{ type: 'contract' as const, topics: [['AAA']] }];

    const subscription = subscribeContractEvents({
      network: 'testnet',
      server: server as unknown as rpc.Server,
      filters,
      cursor: 'cursor-8',
      limit: 25,
      pollIntervalMs: 100,
    });

    await vi.advanceTimersByTimeAsync(1);
    expect(server.getLatestLedger).not.toHaveBeenCalled();
    expect(server.getEvents).toHaveBeenCalledWith({
      filters,
      cursor: 'cursor-8',
      limit: 25,
    });
    expect(subscription.getCursor()).toBe('cursor-9');

    subscription.unsubscribe();
  });

  it('falls back to the latest ledger when the response has no cursor', async () => {
    vi.useFakeTimers();
    const server = createServerMock();
    server.getEvents
      .mockResolvedValueOnce(makeResponse([], '', 600))
      .mockResolvedValueOnce(makeResponse([], 'cursor-1', 601));

    const subscription = subscribeContractEvents({
      network: 'testnet',
      server: server as unknown as rpc.Server,
      startLedger: 100,
      pollIntervalMs: 50,
    });

    await vi.advanceTimersByTimeAsync(1);
    expect(server.getEvents).toHaveBeenNthCalledWith(1, {
      filters: [{}],
      startLedger: 100,
      limit: 100,
    });

    await vi.advanceTimersByTimeAsync(50);
    expect(server.getEvents).toHaveBeenNthCalledWith(2, {
      filters: [{}],
      startLedger: 601,
      limit: 100,
    });

    subscription.unsubscribe();
  });

  it('pauses and resumes polling without losing the cursor', async () => {
    vi.useFakeTimers();
    const server = createServerMock();
    server.getEvents
      .mockResolvedValueOnce(makeResponse(['ev-1'], 'cursor-1'))
      .mockResolvedValueOnce(makeResponse(['ev-2'], 'cursor-2'));

    const subscription = subscribeContractEvents({
      network: 'testnet',
      server: server as unknown as rpc.Server,
      cursor: 'start',
      pollIntervalMs: 100,
    });

    await vi.advanceTimersByTimeAsync(1);
    expect(server.getEvents).toHaveBeenCalledTimes(1);

    subscription.pause();
    expect(subscription.isPaused()).toBe(true);
    expect(subscription.isListening()).toBe(false);
    await vi.advanceTimersByTimeAsync(500);
    expect(server.getEvents).toHaveBeenCalledTimes(1);

    subscription.resume();
    expect(subscription.isPaused()).toBe(false);
    expect(subscription.isListening()).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(server.getEvents).toHaveBeenCalledTimes(2);
    expect(server.getEvents).toHaveBeenNthCalledWith(2, {
      filters: [{}],
      cursor: 'cursor-1',
      limit: 100,
    });

    subscription.unsubscribe();
    expect(subscription.isListening()).toBe(false);
  });

  it('maps poll errors to StellarKitError and keeps polling', async () => {
    vi.useFakeTimers();
    const server = createServerMock();
    server.getEvents
      .mockRejectedValueOnce({ status: 503 })
      .mockResolvedValueOnce(makeResponse([], 'cursor-1'));
    const onError = vi.fn();

    const subscription = subscribeContractEvents({
      network: 'testnet',
      server: server as unknown as rpc.Server,
      pollIntervalMs: 100,
      onError,
    });

    await vi.advanceTimersByTimeAsync(1);
    expect(onError).toHaveBeenCalledTimes(1);
    const mapped = getTestItem(onError.mock.calls, 0)[0];
    expect(mapped).toBeInstanceOf(StellarKitError);
    expect(mapped.code).toBe(StellarErrorCode.NETWORK_UNAVAILABLE);

    await vi.advanceTimersByTimeAsync(100);
    expect(server.getEvents).toHaveBeenCalledTimes(2);

    subscription.unsubscribe();
  });

  it('stops polling on unsubscribe and abort without dangling timers', async () => {
    vi.useFakeTimers();
    const server = createServerMock();
    server.getEvents.mockResolvedValue(makeResponse(['ev-1'], 'cursor-1'));

    const subscription = subscribeContractEvents({
      network: 'testnet',
      server: server as unknown as rpc.Server,
      pollIntervalMs: 100,
    });
    await vi.advanceTimersByTimeAsync(1);
    expect(server.getEvents).toHaveBeenCalledTimes(1);

    subscription.unsubscribe();
    await vi.advanceTimersByTimeAsync(500);
    expect(server.getEvents).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    const controller = new AbortController();
    const second = subscribeContractEvents({
      network: 'testnet',
      server: server as unknown as rpc.Server,
      pollIntervalMs: 100,
      signal: controller.signal,
    });
    await vi.advanceTimersByTimeAsync(1);
    controller.abort();
    expect(second.isListening()).toBe(false);
    await vi.advanceTimersByTimeAsync(500);
    expect(vi.getTimerCount()).toBe(0);

    const alreadyAborted = subscribeContractEvents({
      network: 'testnet',
      server: server as unknown as rpc.Server,
      signal: controller.signal,
    });
    expect(alreadyAborted.isListening()).toBe(false);
    expect(server.getEvents).toHaveBeenCalledTimes(2);
  });

  it('rejects invalid options with StellarKitError(INVALID_INPUT)', () => {
    const server = createServerMock() as unknown as rpc.Server;
    for (const options of [
      { pollIntervalMs: 0 },
      { pollIntervalMs: Number.NaN },
      { limit: 0 },
      { limit: 1.5 },
      { startLedger: 0 },
    ]) {
      expect(() => subscribeContractEvents({ network: 'testnet', server, ...options })).toThrow(
        StellarKitError,
      );
      try {
        subscribeContractEvents({ network: 'testnet', server, ...options });
      } catch (error) {
        expect((error as StellarKitError).code).toBe(StellarErrorCode.INVALID_INPUT);
      }
    }
  });
});
