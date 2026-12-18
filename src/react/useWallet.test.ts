import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';

// Lightweight in-memory React hooks harness for testing useWallet without a DOM/React runtime.
const hookRuntime = (() => {
  let contextValue: unknown = null;
  let states: unknown[] = [];
  let refs: { current: unknown }[] = [];
  let cleanups: (() => void)[] = [];
  let stateIdx = 0;
  let refIdx = 0;
  let effectRan = false;
  let stateUpdatesAfterUnmount = 0;
  let unmounted = false;

  return {
    reset(ctx: unknown) {
      contextValue = ctx;
      states = [];
      refs = [];
      cleanups = [];
      stateIdx = 0;
      refIdx = 0;
      effectRan = false;
      stateUpdatesAfterUnmount = 0;
      unmounted = false;
    },
    beginRender() {
      stateIdx = 0;
      refIdx = 0;
    },
    getContext() {
      return contextValue;
    },
    useState<T>(initial: T | (() => T)): [T, (v: T | ((prev: T) => T)) => void] {
      const idx = stateIdx++;
      if (!(idx in states)) {
        states[idx] = typeof initial === 'function' ? (initial as () => T)() : initial;
      }
      const setState = (v: T | ((prev: T) => T)) => {
        if (unmounted) {
          stateUpdatesAfterUnmount += 1;
        }
        states[idx] = typeof v === 'function' ? (v as (prev: T) => T)(states[idx] as T) : v;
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
    useEffect(effect: () => void | (() => void)) {
      if (!effectRan) {
        const cleanup = effect();
        if (typeof cleanup === 'function') {
          cleanups.push(cleanup);
        }
      }
    },
    finishInitialEffects() {
      effectRan = true;
    },
    unmount() {
      unmounted = true;
      for (const cleanup of cleanups) {
        cleanup();
      }
      cleanups = [];
    },
    getStateUpdatesAfterUnmount() {
      return stateUpdatesAfterUnmount;
    },
  };
})();

vi.mock('react', () => ({
  createContext: <T>(defaultValue: T) => ({ Provider: () => null, _defaultValue: defaultValue }),
  createElement: (_type: unknown, props: unknown, ...children: unknown[]) => ({
    props,
    children,
  }),
  useContext: () => hookRuntime.getContext(),
  useState: <T>(initial: T | (() => T)) => hookRuntime.useState(initial),
  useRef: <T>(initial: T) => hookRuntime.useRef(initial),
  useEffect: (effect: () => void | (() => void)) => hookRuntime.useEffect(effect),
  useCallback: <T>(cb: T) => cb,
}));

import { useWallet, type UseWalletOptions, type UseWalletResult } from './useWallet';
import type { WalletManager } from './context';

function renderUseWallet(
  walletManager: WalletManager | null,
  options?: UseWalletOptions,
  network?: 'testnet' | 'mainnet',
) {
  hookRuntime.reset(walletManager ? { walletManager, network } : null);
  const render = (): UseWalletResult => {
    hookRuntime.beginRender();
    const result = useWallet(options);
    hookRuntime.finishInitialEffects();
    return result;
  };
  return {
    render,
    unmount: () => hookRuntime.unmount(),
  };
}

describe('useWallet React hook', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('throws StellarKitError when used outside StellarProvider', () => {
    const { render } = renderUseWallet(null);
    expect(() => render()).toThrowError(StellarKitError);
  });

  it('tracks idle -> connecting -> connected -> idle and clearError cleanly', async () => {
    let resolveConnect!: (key: string) => void;
    const walletManager: WalletManager = {
      connect: vi.fn().mockImplementation(
        () =>
          new Promise<string>((resolve) => {
            resolveConnect = resolve;
          }),
      ),
      disconnect: vi.fn().mockResolvedValue(undefined),
      signTransaction: vi.fn().mockResolvedValue('SIGNED_XDR'),
      getAvailableWallets: () => ['freighter', 'albedo'],
      getActiveWalletId: () => null,
    };

    const { render } = renderUseWallet(walletManager, { autoReconnect: false }, 'testnet');

    let state = render();
    expect(state.status).toBe('idle');
    expect(state.publicKey).toBeNull();
    expect(state.availableWallets).toEqual(['freighter', 'albedo']);

    const connectPromise = state.connect('freighter');
    state = render();
    expect(state.status).toBe('connecting');

    resolveConnect('GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF');
    await connectPromise;

    state = render();
    expect(state.status).toBe('connected');
    expect(state.publicKey).toBe('GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF');
    expect(state.activeWalletId).toBe('freighter');
    expect(state.error).toBeNull();

    const signed = await state.signTransaction({} as Transaction);
    expect(signed).toBe('SIGNED_XDR');

    await state.disconnect();
    state = render();
    expect(state.status).toBe('idle');
    expect(state.publicKey).toBeNull();
    expect(state.activeWalletId).toBeNull();
  });

  it('maps wallet errors to StellarKitError and clears them with clearError()', async () => {
    const walletManager: WalletManager = {
      connect: vi.fn().mockRejectedValue(new Error('User rejected the request')),
      disconnect: vi.fn(),
      signTransaction: vi.fn(),
    };

    const { render } = renderUseWallet(walletManager, { autoReconnect: false });
    let state = render();

    await expect(state.connect('freighter')).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof StellarKitError && err.code === StellarErrorCode.USER_REJECTED,
    );

    state = render();
    expect(state.status).toBe('error');
    expect(state.error?.code).toBe(StellarErrorCode.USER_REJECTED);

    state.clearError();
    state = render();
    expect(state.error).toBeNull();
    expect(state.status).toBe('idle');
  });

  it('prevents React state updates after unmount during slow wallet popups', async () => {
    const walletManager: WalletManager = {
      connect: vi.fn().mockImplementation(
        () =>
          new Promise<string>((resolve) => {
            setTimeout(
              () => resolve('GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF'),
              5_000,
            );
          }),
      ),
      disconnect: vi.fn(),
      signTransaction: vi.fn(),
    };

    const { render, unmount } = renderUseWallet(walletManager, { autoReconnect: false });
    const state = render();

    const connectPromise = state.connect('freighter');
    unmount();

    await vi.advanceTimersByTimeAsync(5_000);
    const result = await connectPromise;

    expect(result).toBeNull();
    expect(hookRuntime.getStateUpdatesAfterUnmount()).toBe(0);
  });

  it('ignores stale connection attempts when switching wallets', async () => {
    let resolveFirst!: (key: string) => void;
    let resolveSecond!: (key: string) => void;

    const walletManager: WalletManager = {
      connect: vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise<string>((resolve) => {
              resolveFirst = resolve;
            }),
        )
        .mockImplementationOnce(
          () =>
            new Promise<string>((resolve) => {
              resolveSecond = resolve;
            }),
        ),
      disconnect: vi.fn(),
      signTransaction: vi.fn(),
    };

    const { render } = renderUseWallet(walletManager, { autoReconnect: false });
    let state = render();

    const p1 = state.connect('freighter');
    const p2 = state.connect('albedo');

    resolveSecond('GALBEDO_KEY');
    await p2;

    resolveFirst('GFREIGHTER_STALE_KEY');
    expect(await p1).toBeNull();

    state = render();
    expect(state.status).toBe('connected');
    expect(state.publicKey).toBe('GALBEDO_KEY');
    expect(state.activeWalletId).toBe('albedo');
  });
});
