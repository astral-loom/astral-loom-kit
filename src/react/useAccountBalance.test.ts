import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';
import { AccountBalanceSummary, fetchAccountBalanceSummary } from '../network/account';

// Lightweight synchronous React hook harness for testing hooks without installing React/RTL.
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

import { clearAccountBalanceCache, useAccountBalance } from './useAccountBalance';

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

function makeSummary(publicKey: string, nativeBalance = '100.0000000'): AccountBalanceSummary {
  return {
    publicKey,
    sequence: '12345',
    subentryCount: 1,
    numSponsoring: 0,
    numSponsored: 0,
    minReserveXlm: '1.5000000',
    nativeBalance,
    availableNativeBalance: '98.5000000',
    balances: [{ assetType: 'native', assetCode: 'XLM', balance: nativeBalance }],
  };
}

describe('fetchAccountBalanceSummary', () => {
  it('fetches account balances and computes minimum XLM reserve', async () => {
    const pk = Keypair.random().publicKey();
    const mockFetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({
        id: pk,
        sequence: '999',
        subentry_count: 2,
        num_sponsoring: 1,
        num_sponsored: 0,
        balances: [
          { asset_type: 'native', balance: '50.0000000', selling_liabilities: '2.0000000' },
          {
            asset_type: 'credit_alphanum4',
            asset_code: 'USDC',
            asset_issuer: Keypair.random().publicKey(),
            balance: '25.0000000',
          },
        ],
      }),
    } as unknown as Response);

    const summary = await fetchAccountBalanceSummary({
      publicKey: pk,
      network: 'testnet',
      fetchFn: mockFetch,
    });
    expect(summary.minReserveXlm).toBe('2.5000000'); // (2 + 2 + 1 - 0) * 0.5
    expect(summary.nativeBalance).toBe('50.0000000');
    expect(summary.availableNativeBalance).toBe('45.5000000'); // 50 - 2.5 - 2.0
    expect(summary.balances).toHaveLength(2);
    expect(summary.balances[1]?.assetCode).toBe('USDC');
  });

  it('maps 404 responses to StellarErrorCode.NO_DESTINATION and rejects invalid keys', async () => {
    await expect(fetchAccountBalanceSummary({ publicKey: 'INVALID' })).rejects.toMatchObject({
      code: StellarErrorCode.TRANSACTION_MALFORMED,
    });

    const pk = Keypair.random().publicKey();
    const mockFetch = vi.fn().mockResolvedValueOnce({ ok: false, status: 404 } as Response);
    await expect(
      fetchAccountBalanceSummary({ publicKey: pk, fetchFn: mockFetch }),
    ).rejects.toMatchObject({
      code: StellarErrorCode.NO_DESTINATION,
    });
  });
});

describe('useAccountBalance', () => {
  beforeEach(() => {
    resetHarness();
    clearAccountBalanceCache();
  });

  afterEach(() => {
    resetHarness();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('skips network requests for empty or invalid public keys', () => {
    const fetcher = vi.fn();
    const r1 = renderHook(() => useAccountBalance({ publicKey: '', fetcher }));
    expect(fetcher).not.toHaveBeenCalled();
    expect(r1.data).toBeNull();
    expect(r1.loading).toBe(false);

    const r2 = renderHook(() => useAccountBalance({ publicKey: 'NOT_A_KEY', fetcher }));
    expect(fetcher).not.toHaveBeenCalled();
    expect(r2.error).toBeNull();
  });

  it('fetches account summary, supports manual refetch, and maps errors to StellarKitError', async () => {
    const pk = Keypair.random().publicKey();
    const summary1 = makeSummary(pk, '100.0000000');
    const summary2 = makeSummary(pk, '120.0000000');
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(summary1)
      .mockResolvedValueOnce(summary2)
      .mockRejectedValueOnce(new Error('Horizon unavailable'));

    renderHook(() => useAccountBalance({ publicKey: pk, network: 'testnet', fetcher }));
    await Promise.resolve();
    await Promise.resolve();

    let state = renderHook(() => useAccountBalance({ publicKey: pk, network: 'testnet', fetcher }));
    expect(state.data).toEqual(summary1);
    expect(state.loading).toBe(false);
    expect(state.error).toBeNull();

    await state.refetch();
    state = renderHook(() => useAccountBalance({ publicKey: pk, network: 'testnet', fetcher }));
    expect(state.data).toEqual(summary2);

    await state.refetch();
    state = renderHook(() => useAccountBalance({ publicKey: pk, network: 'testnet', fetcher }));
    expect(state.error).toBeInstanceOf(StellarKitError);
    expect(state.error?.message).toContain('Horizon unavailable');
  });

  it('aborts stale in-flight requests and prevents stale-closure overwrites when publicKey switches', async () => {
    const pk1 = Keypair.random().publicKey();
    const pk2 = Keypair.random().publicKey();
    const signals: AbortSignal[] = [];

    let resolveFirst!: (val: AccountBalanceSummary) => void;
    const firstPromise = new Promise<AccountBalanceSummary>((resolve) => {
      resolveFirst = resolve;
    });

    const fetcher = vi.fn(({ publicKey, signal }: { publicKey: string; signal?: AbortSignal }) => {
      if (signal) signals.push(signal);
      if (publicKey === pk1) return firstPromise;
      return Promise.resolve(makeSummary(pk2, '500.0000000'));
    });

    renderHook(() => useAccountBalance({ publicKey: pk1, network: 'testnet', fetcher }));
    renderHook(() => useAccountBalance({ publicKey: pk2, network: 'testnet', fetcher }));

    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);

    await Promise.resolve();
    await Promise.resolve();

    // Resolve the stale first request AFTER the second request already completed
    resolveFirst(makeSummary(pk1, '1.0000000'));
    await Promise.resolve();
    await Promise.resolve();

    const state = renderHook(() =>
      useAccountBalance({ publicKey: pk2, network: 'testnet', fetcher }),
    );
    expect(state.data?.publicKey).toBe(pk2);
    expect(state.data?.nativeBalance).toBe('500.0000000');
  });

  it('uses an injected Clock to expire cached balances deterministically', async () => {
    const pk = Keypair.random().publicKey();
    let currentTime = 1_000;
    const clock = { now: () => currentTime };
    const summary1 = makeSummary(pk, '100.0000000');
    const summary2 = makeSummary(pk, '200.0000000');
    const fetcher = vi.fn().mockResolvedValueOnce(summary1).mockResolvedValueOnce(summary2);
    const options = {
      publicKey: pk,
      network: 'testnet' as const,
      cacheTtlMs: 100,
      clock,
      fetcher,
    };

    renderHook(() => useAccountBalance(options));
    await Promise.resolve();
    await Promise.resolve();
    expect(fetcher).toHaveBeenCalledTimes(1);

    resetHarness();
    currentTime = 1_050;
    const cachedState = renderHook(() => useAccountBalance(options));
    expect(cachedState.data).toEqual(summary1);
    expect(fetcher).toHaveBeenCalledTimes(1);

    resetHarness();
    currentTime = 1_101;
    renderHook(() => useAccountBalance(options));
    await Promise.resolve();
    await Promise.resolve();
    const refreshedState = renderHook(() => useAccountBalance(options));
    expect(refreshedState.data).toEqual(summary2);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('polls on refreshIntervalMs and tears down the timer on unmount', async () => {
    vi.useFakeTimers();
    const pk = Keypair.random().publicKey();
    const fetcher = vi.fn().mockResolvedValue(makeSummary(pk));

    renderHook(() =>
      useAccountBalance({ publicKey: pk, network: 'testnet', refreshIntervalMs: 5000, fetcher }),
    );
    expect(fetcher).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(10000);
    expect(fetcher).toHaveBeenCalledTimes(3);

    // Unmount
    resetHarness();
    vi.advanceTimersByTime(15000);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});
