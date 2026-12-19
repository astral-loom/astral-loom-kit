import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Contract, nativeToScVal, rpc } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';


function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const hookRuntime = vi.hoisted(() => {
  let states: unknown[] = [];
  let refs: { current: unknown }[] = [];
  let effects: Array<{ deps?: readonly unknown[]; cleanup?: () => void }> = [];
  let pending: Array<{
    idx: number;
    effect: () => void | (() => void);
    deps?: readonly unknown[];
  }> = [];
  let stateIdx = 0;
  let refIdx = 0;
  let effectIdx = 0;
  let stateUpdatesAfterUnmount = 0;
  let unmounted = false;

  const depsChanged = (
    prev: readonly unknown[] | undefined,
    next: readonly unknown[] | undefined,
  ): boolean => {
    if (!prev || !next || prev.length !== next.length) {
      return true;
    }
    return prev.some((value, index) => !Object.is(value, next[index]));
  };

  return {
    reset() {
      states = [];
      refs = [];
      effects = [];
      pending = [];
      stateIdx = 0;
      refIdx = 0;
      effectIdx = 0;
      stateUpdatesAfterUnmount = 0;
      unmounted = false;
    },
    beginRender() {
      stateIdx = 0;
      refIdx = 0;
      effectIdx = 0;
      pending = [];
    },
    commitEffects() {
      for (const item of pending) {
        const prev = effects[item.idx];
        prev?.cleanup?.();
        const cleanup = item.effect();
        effects[item.idx] = {
          ...(item.deps === undefined ? {} : { deps: item.deps }),
          ...(typeof cleanup === 'function' ? { cleanup } : {}),
        };
      }
      pending = [];
    },
    unmount() {
      unmounted = true;
      for (const item of effects) {
        item.cleanup?.();
      }
      effects = [];
    },
    getStateUpdatesAfterUnmount() {
      return stateUpdatesAfterUnmount;
    },
    useState<T>(initial: T | (() => T)): [T, (value: T | ((prev: T) => T)) => void] {
      const idx = stateIdx++;
      if (!(idx in states)) {
        states[idx] = typeof initial === 'function' ? (initial as () => T)() : initial;
      }
      const setState = (value: T | ((prev: T) => T)) => {
        if (unmounted) {
          stateUpdatesAfterUnmount += 1;
        }
        states[idx] =
          typeof value === 'function' ? (value as (prev: T) => T)(states[idx] as T) : value;
      };
      return [states[idx] as T, setState];
    },
    useRef<T>(initial: T): { current: T } {
      const idx = refIdx++;
      if (!(idx in refs)) {
        refs[idx] = { current: initial };
      }
      return refs[idx] as { current: T };
    },
    useEffect(effect: () => void | (() => void), deps?: readonly unknown[]) {
      const idx = effectIdx++;
      const prev = effects[idx];
      if (!prev || depsChanged(prev.deps, deps)) {
        pending.push({ idx, effect, ...(deps === undefined ? {} : { deps }) });
      }
    },
  };
});

vi.mock('react', () => ({
  useState: <T>(initial: T | (() => T)) => hookRuntime.useState(initial),
  useRef: <T>(initial: T) => hookRuntime.useRef(initial),
  useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) =>
    hookRuntime.useEffect(effect, deps),
  useCallback: <T>(fn: T) => fn,
  useMemo: <T>(factory: () => T) => factory(),
  createContext: <T>(defaultValue: T) => ({ Provider: () => null, _defaultValue: defaultValue }),
  useContext: () => null,
  createElement: () => null,
}));

import {
  useContractEvents,
  type UseContractEventsOptions,
  type UseContractEventsResult,
} from './useContractEvents';

const CONTRACT_ID = 'CA3D5KRYM6CB7OWQ6TWYRR3Z4T7GNZLKERYNZGGA5SOAOPIFY6YQGAXE';

function makeRawEvent(id: string, value = 1): rpc.Api.EventResponse {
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

function makeResponse(ids: string[], cursor: string) {
  return {
    events: ids.map((id) => makeRawEvent(id)),
    cursor,
    latestLedger: 101,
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

function setupHook(initialOptions: UseContractEventsOptions) {
  hookRuntime.reset();
  const render = (options: UseContractEventsOptions = initialOptions): UseContractEventsResult => {
    hookRuntime.beginRender();
    const result = useContractEvents(options);
    hookRuntime.commitEffects();
    return result;
  };
  return { render, unmount: () => hookRuntime.unmount() };
}

describe('useContractEvents React hook', () => {
  let server: ReturnType<typeof createServerMock>;
  let baseOptions: UseContractEventsOptions;

  beforeEach(() => {
    vi.useFakeTimers();
    server = createServerMock();
    baseOptions = {
      network: 'testnet',
      contractIds: [CONTRACT_ID],
      server: server as unknown as rpc.Server,
      pollIntervalMs: 100,
    };
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('rejects invalid maxEvents with StellarKitError(INVALID_INPUT)', () => {
    for (const maxEvents of [0, -1, 1.5, Number.NaN]) {
      const { render } = setupHook({ ...baseOptions, maxEvents });
      expect(() => render()).toThrow(StellarKitError);
      try {
        render();
      } catch (error) {
        expect((error as StellarKitError).code).toBe(StellarErrorCode.INVALID_INPUT);
      }
    }
  });

  it('appends decoded events, deduplicates, and enforces the maxEvents ring buffer', async () => {
    server.getEvents
      .mockResolvedValueOnce(makeResponse(['ev-1', 'ev-2'], 'cursor-1'))
      .mockResolvedValueOnce(makeResponse(['ev-2', 'ev-3'], 'cursor-2'));

    const { render } = setupHook({ ...baseOptions, maxEvents: 2 });
    let state = render();
    expect(state.events).toEqual([]);

    await vi.advanceTimersByTimeAsync(1);
    state = render();
    expect(state.isListening).toBe(true);
    expect(state.events.map((event) => event.id)).toEqual(['ev-1', 'ev-2']);
    expect(getTestItem(state.events, 0).topic).toEqual(['swap']);

    await vi.advanceTimersByTimeAsync(100);
    state = render();
    expect(state.events.map((event) => event.id)).toEqual(['ev-2', 'ev-3']);
    expect(state.isListening).toBe(true);
    expect(state.error).toBeNull();
  });

  it('pauses and resumes polling while preserving the cursor position', async () => {
    server.getEvents
      .mockResolvedValueOnce(makeResponse(['ev-1'], 'cursor-1'))
      .mockResolvedValueOnce(makeResponse(['ev-2'], 'cursor-2'));

    const { render } = setupHook(baseOptions);
    render();
    await vi.advanceTimersByTimeAsync(1);
    let state = render();
    expect(state.events.map((event) => event.id)).toEqual(['ev-1']);

    state.pause();
    state = render();
    expect(state.isListening).toBe(false);
    await vi.advanceTimersByTimeAsync(500);
    expect(server.getEvents).toHaveBeenCalledTimes(1);

    state.resume();
    state = render();
    expect(state.isListening).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(server.getEvents).toHaveBeenNthCalledWith(2, {
      filters: [{ type: 'contract', contractIds: [CONTRACT_ID] }],
      cursor: 'cursor-1',
      limit: 100,
    });
    state = render();
    expect(state.events.map((event) => event.id)).toEqual(['ev-1', 'ev-2']);
  });

  it('clears buffered events without stopping the subscription', async () => {
    server.getEvents.mockResolvedValueOnce(makeResponse(['ev-1'], 'cursor-1'));
    const { render } = setupHook(baseOptions);
    render();
    await vi.advanceTimersByTimeAsync(1);
    let state = render();
    expect(state.events).toHaveLength(1);

    state.clear();
    state = render();
    expect(state.events).toEqual([]);
    expect(state.isListening).toBe(true);
  });

  it('maps subscription errors to StellarKitError', async () => {
    server.getEvents.mockRejectedValueOnce({ status: 503 });
    const { render } = setupHook(baseOptions);
    render();
    await vi.advanceTimersByTimeAsync(1);
    const state = render();
    expect(state.error).toBeInstanceOf(StellarKitError);
    expect(state.error?.code).toBe(StellarErrorCode.NETWORK_UNAVAILABLE);
  });

  it('unsubscribes cleanly on unmount with no dangling timers or state updates', async () => {
    let resolvePending!: (response: rpc.Api.GetEventsResponse) => void;
    server.getEvents.mockImplementationOnce(
      () =>
        new Promise<rpc.Api.GetEventsResponse>((resolve) => {
          resolvePending = resolve;
        }),
    );

    const { render, unmount } = setupHook(baseOptions);
    render();
    await vi.advanceTimersByTimeAsync(1);
    expect(server.getEvents).toHaveBeenCalledTimes(1);

    unmount();
    resolvePending(makeResponse(['ev-late'], 'cursor-late'));
    await vi.advanceTimersByTimeAsync(500);

    expect(hookRuntime.getStateUpdatesAfterUnmount()).toBe(0);
    expect(server.getEvents).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('re-subscribes on filter change and ignores events from the previous subscription', async () => {
    let resolveFirst!: (response: rpc.Api.GetEventsResponse) => void;
    server.getEvents
      .mockImplementationOnce(
        () =>
          new Promise<rpc.Api.GetEventsResponse>((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockResolvedValueOnce(makeResponse(['ev-new'], 'cursor-new'));

    const { render } = setupHook(baseOptions);
    render();
    await vi.advanceTimersByTimeAsync(1);

    const otherContract = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAD2KM';
    const nextOptions = { ...baseOptions, contractIds: [otherContract] };
    render(nextOptions);
    await vi.advanceTimersByTimeAsync(1);
    expect(server.getEvents).toHaveBeenCalledTimes(2);
    expect(server.getEvents).toHaveBeenNthCalledWith(2, {
      filters: [{ type: 'contract', contractIds: [otherContract] }],
      startLedger: 10,
      limit: 100,
    });

    resolveFirst(makeResponse(['ev-old'], 'cursor-old'));
    await vi.advanceTimersByTimeAsync(1);
    const state = render(nextOptions);
    expect(state.events.map((event) => event.id)).toEqual(['ev-new']);
    await vi.advanceTimersByTimeAsync(50);
    expect(server.getEvents).toHaveBeenCalledTimes(2);
  });
});
