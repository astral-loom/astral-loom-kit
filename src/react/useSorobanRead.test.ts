import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { nativeToScVal } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';
import { ReadContractParams } from '../soroban';

interface HookState {
  states: unknown[];
  refs: Array<{ current: unknown }>;
  effects: Array<{ deps?: readonly unknown[]; cleanup?: () => void }>;
  callbacks: Array<{ fn: unknown; deps?: readonly unknown[] }>;
  stateCursor: number;
  refCursor: number;
  effectCursor: number;
  callbackCursor: number;
  pendingEffects: Array<() => void>;
}

const harness: HookState = {
  states: [],
  refs: [],
  effects: [],
  callbacks: [],
  stateCursor: 0,
  refCursor: 0,
  effectCursor: 0,
  callbackCursor: 0,
  pendingEffects: [],
};

function depsChanged(prev?: readonly unknown[], next?: readonly unknown[]): boolean {
  if (!prev || !next || prev.length !== next.length) return true;
  for (let i = 0; i < prev.length; i++) {
    if (!Object.is(prev[i], next[i])) return true;
  }
  return false;
}

vi.mock('react', () => ({
  useState: (initial: unknown) => {
    const idx = harness.stateCursor++;
    if (!(idx in harness.states)) {
      harness.states[idx] = typeof initial === 'function' ? (initial as () => unknown)() : initial;
    }
    const setState = (next: unknown) => {
      harness.states[idx] =
        typeof next === 'function'
          ? (next as (prev: unknown) => unknown)(harness.states[idx])
          : next;
    };
    return [harness.states[idx], setState];
  },
  useRef: (initial: unknown) => {
    const idx = harness.refCursor++;
    if (!(idx in harness.refs)) {
      harness.refs[idx] = { current: initial };
    }
    return harness.refs[idx];
  },
  useCallback: (fn: unknown, deps: readonly unknown[]) => {
    const idx = harness.callbackCursor++;
    const prev = harness.callbacks[idx];
    if (!prev || depsChanged(prev.deps, deps)) {
      harness.callbacks[idx] = { fn, deps };
    }
    const callback = harness.callbacks[idx];
    if (!callback) throw new Error('Missing callback in hook harness.');
    return callback.fn;
  },
  useEffect: (effect: () => void | (() => void), deps?: readonly unknown[]) => {
    const idx = harness.effectCursor++;
    const prev = harness.effects[idx];
    if (!prev || depsChanged(prev.deps, deps)) {
      harness.pendingEffects.push(() => {
        prev?.cleanup?.();
        const cleanup = effect();
        harness.effects[idx] = {
          ...(deps !== undefined ? { deps } : {}),
          ...(typeof cleanup === 'function' ? { cleanup } : {}),
        };
      });
    }
  },
}));

import { serializeScValArgs, useSorobanRead } from './useSorobanRead';

function resetHarness() {
  for (const eff of harness.effects) {
    eff?.cleanup?.();
  }
  harness.states = [];
  harness.refs = [];
  harness.effects = [];
  harness.callbacks = [];
  harness.stateCursor = 0;
  harness.refCursor = 0;
  harness.effectCursor = 0;
  harness.callbackCursor = 0;
  harness.pendingEffects = [];
}

function renderHook<T>(fn: () => T): T {
  harness.stateCursor = 0;
  harness.refCursor = 0;
  harness.effectCursor = 0;
  harness.callbackCursor = 0;
  harness.pendingEffects = [];
  const result = fn();
  const effects = harness.pendingEffects.splice(0);
  for (const run of effects) {
    run();
  }
  return result;
}

const VALID_CONTRACT_ID = 'CAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABSC4';

describe('serializeScValArgs', () => {
  it('produces identical base64 XDR keys for equivalent ScVal arrays and differs on value change', () => {
    expect(serializeScValArgs()).toBe('');
    expect(serializeScValArgs([])).toBe('');

    const key1 = serializeScValArgs([nativeToScVal(42, { type: 'u32' })]);
    const key2 = serializeScValArgs([nativeToScVal(42, { type: 'u32' })]);
    const key3 = serializeScValArgs([nativeToScVal(99, { type: 'u32' })]);

    expect(key1).toBe(key2);
    expect(key1).not.toBe(key3);
  });
});

describe('useSorobanRead', () => {
  beforeEach(() => {
    resetHarness();
  });

  afterEach(() => {
    resetHarness();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does not re-fetch when fresh ScVal array literals have identical serialized XDR, and re-fetches when args change', async () => {
    const reader = vi.fn().mockResolvedValue(1000n);

    renderHook(() =>
      useSorobanRead<bigint>({
        contractId: VALID_CONTRACT_ID,
        method: 'balance',
        args: [nativeToScVal(1, { type: 'u32' })],
        network: 'testnet',
        reader,
      }),
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(reader).toHaveBeenCalledTimes(1);

    // Re-render with a brand new array literal containing the same ScVal value
    renderHook(() =>
      useSorobanRead<bigint>({
        contractId: VALID_CONTRACT_ID,
        method: 'balance',
        args: [nativeToScVal(1, { type: 'u32' })],
        network: 'testnet',
        reader,
      }),
    );
    expect(reader).toHaveBeenCalledTimes(1);

    // Re-render with a different ScVal value -> should re-fetch
    reader.mockResolvedValueOnce(2000n);
    renderHook(() =>
      useSorobanRead<bigint>({
        contractId: VALID_CONTRACT_ID,
        method: 'balance',
        args: [nativeToScVal(2, { type: 'u32' })],
        network: 'testnet',
        reader,
      }),
    );
    await Promise.resolve();
    await Promise.resolve();
    expect(reader).toHaveBeenCalledTimes(2);

    const state = renderHook(() =>
      useSorobanRead<bigint>({
        contractId: VALID_CONTRACT_ID,
        method: 'balance',
        args: [nativeToScVal(2, { type: 'u32' })],
        network: 'testnet',
        reader,
      }),
    );
    expect(state.data).toBe(2000n);
  });

  it('respects enabled: false and maps errors cleanly to StellarKitError', async () => {
    const reader = vi.fn().mockRejectedValueOnce({
      latestLedger: 123,
      error: 'HostError: Error(Contract, #7)',
    });

    renderHook(() =>
      useSorobanRead({
        contractId: VALID_CONTRACT_ID,
        method: 'get_price',
        enabled: false,
        reader,
      }),
    );
    expect(reader).not.toHaveBeenCalled();

    renderHook(() =>
      useSorobanRead({
        contractId: VALID_CONTRACT_ID,
        method: 'get_price',
        enabled: true,
        reader,
      }),
    );
    await Promise.resolve();
    await Promise.resolve();

    const state = renderHook(() =>
      useSorobanRead({
        contractId: VALID_CONTRACT_ID,
        method: 'get_price',
        enabled: true,
        reader,
      }),
    );
    expect(state.error).toBeInstanceOf(StellarKitError);
    expect(state.error?.code).toBe(StellarErrorCode.SIMULATION_FAILED);
  });

  it('aborts in-flight simulations on argument change and unmount, and cleans up polling timers', async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const reader = vi.fn(async (params: ReadContractParams) => {
      if (params.signal) signals.push(params.signal);
      return 'ok';
    });

    renderHook(() =>
      useSorobanRead<string>({
        contractId: VALID_CONTRACT_ID,
        method: 'status',
        refetchIntervalMs: 3000,
        reader: reader as <T = unknown>(params: ReadContractParams) => Promise<T>,
      }),
    );
    expect(reader).toHaveBeenCalledTimes(1);
    expect(signals[0]?.aborted).toBe(false);

    vi.advanceTimersByTime(6000);
    expect(reader).toHaveBeenCalledTimes(3);

    // Unmount should abort the latest signal and clear the interval
    resetHarness();
    expect(signals.at(-1)?.aborted).toBe(true);

    vi.advanceTimersByTime(9000);
    expect(reader).toHaveBeenCalledTimes(3);
  });
});
