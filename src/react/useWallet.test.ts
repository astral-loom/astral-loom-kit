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

async function flushMicrotasks(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve();
  }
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

  it('auto-reconnects on mount using getPublicKey and maps failures', async () => {
    const existingKey = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
    const walletManager: WalletManager = {
      connect: vi.fn(),
      disconnect: vi.fn(),
      signTransaction: vi.fn(),
      getPublicKey: vi.fn().mockResolvedValue(existingKey),
      getActiveWalletId: () => 'freighter',
    };

    const { render } = renderUseWallet(walletManager, undefined, 'testnet');
    render();
    await flushMicrotasks();
    const state = render();
    expect(state.status).toBe('connected');
    expect(state.publicKey).toBe(existingKey);
    expect(state.activeWalletId).toBe('freighter');
    expect(state.error).toBeNull();

    const failingManager: WalletManager = {
      connect: vi.fn(),
      disconnect: vi.fn(),
      signTransaction: vi.fn(),
      getPublicKey: vi.fn().mockRejectedValue(new Error('User rejected the request')),
    };
    const failing = renderUseWallet(failingManager, undefined, 'testnet');
    failing.render();
    await flushMicrotasks();
    const failedState = failing.render();
    expect(failedState.status).toBe('error');
    expect(failedState.error?.code).toBe(StellarErrorCode.USER_REJECTED);

    const emptyManager: WalletManager = {
      connect: vi.fn(),
      disconnect: vi.fn(),
      signTransaction: vi.fn(),
      getPublicKey: vi.fn().mockResolvedValue(null),
    };
    const empty = renderUseWallet(emptyManager, undefined, 'testnet');
    empty.render();
    await flushMicrotasks();
    const emptyState = empty.render();
    expect(emptyState.status).toBe('idle');
    expect(emptyState.publicKey).toBeNull();
  });

  it('ignores auto-reconnect results that resolve after unmount or a newer connection attempt', async () => {
    let resolveAuto!: (key: string) => void;
    const walletManager: WalletManager = {
      connect: vi.fn().mockResolvedValue('GNEWKEY'),
      disconnect: vi.fn(),
      signTransaction: vi.fn(),
      getPublicKey: vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveAuto = resolve;
          }),
      ),
      getActiveWalletId: () => 'albedo',
    };

    const { render, unmount } = renderUseWallet(walletManager);
    render();
    await flushMicrotasks();
    unmount();
    resolveAuto('GSTALEKEY');
    await flushMicrotasks();
    expect(hookRuntime.getStateUpdatesAfterUnmount()).toBe(0);

    let rejectAuto!: (error: Error) => void;
    const rejectingManager: WalletManager = {
      connect: vi.fn(),
      disconnect: vi.fn(),
      signTransaction: vi.fn(),
      getPublicKey: vi.fn(
        () =>
          new Promise<string>((_resolve, reject) => {
            rejectAuto = reject;
          }),
      ),
    };
    const unmounted = renderUseWallet(rejectingManager);
    unmounted.render();
    await flushMicrotasks();
    unmounted.unmount();
    rejectAuto(new Error('User rejected the request'));
    await flushMicrotasks();
    expect(hookRuntime.getStateUpdatesAfterUnmount()).toBe(0);

    let resolveAuto2!: (key: string) => void;
    const racingManager: WalletManager = {
      connect: vi.fn().mockResolvedValue('GNEWKEY'),
      disconnect: vi.fn(),
      signTransaction: vi.fn(),
      getPublicKey: vi.fn(
        () =>
          new Promise<string>((resolve) => {
            resolveAuto2 = resolve;
          }),
      ),
      getActiveWalletId: () => 'freighter',
    };
    const racing = renderUseWallet(racingManager);
    let state = racing.render();
    await flushMicrotasks();
    const connectPromise = state.connect();
    await connectPromise;
    resolveAuto2('GSTALEKEY');
    await flushMicrotasks();
    state = racing.render();
    expect(state.status).toBe('connected');
    expect(state.publicKey).toBe('GNEWKEY');
    expect(state.activeWalletId).toBe('freighter');
  });

  it('maps disconnect failures and ignores completion after unmount or a newer attempt', async () => {
    const failingManager: WalletManager = {
      connect: vi.fn(),
      disconnect: vi.fn().mockRejectedValue(new Error('User rejected the request')),
      signTransaction: vi.fn(),
    };
    const failing = renderUseWallet(failingManager, { autoReconnect: false });
    let state = failing.render();
    await expect(state.disconnect()).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof StellarKitError && err.code === StellarErrorCode.USER_REJECTED,
    );
    state = failing.render();
    expect(state.status).toBe('error');
    expect(state.error?.code).toBe(StellarErrorCode.USER_REJECTED);

    let resolveDisconnect!: () => void;
    const slowManager: WalletManager = {
      connect: vi.fn(),
      disconnect: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            resolveDisconnect = resolve;
          }),
      ),
      signTransaction: vi.fn(),
    };
    const unmounted = renderUseWallet(slowManager, { autoReconnect: false });
    const unmountedState = unmounted.render();
    const disconnectPromise = unmountedState.disconnect();
    unmounted.unmount();
    resolveDisconnect();
    await disconnectPromise;
    expect(hookRuntime.getStateUpdatesAfterUnmount()).toBe(0);

    let rejectDisconnect!: (error: Error) => void;
    const rejectManager: WalletManager = {
      connect: vi.fn(),
      disconnect: vi.fn(
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectDisconnect = reject;
          }),
      ),
      signTransaction: vi.fn(),
    };
    const rejectUnmounted = renderUseWallet(rejectManager, { autoReconnect: false });
    const rejectState = rejectUnmounted.render();
    const rejectedPromise = rejectState.disconnect();
    const assertion = expect(rejectedPromise).rejects.toMatchObject({
      code: StellarErrorCode.USER_REJECTED,
    });
    rejectUnmounted.unmount();
    rejectDisconnect(new Error('User rejected the request'));
    await assertion;
    expect(hookRuntime.getStateUpdatesAfterUnmount()).toBe(0);

    let resolveFirst!: () => void;
    let resolveSecond!: () => void;
    let disconnectCalls = 0;
    const racingManager: WalletManager = {
      connect: vi.fn(),
      disconnect: vi.fn(
        () =>
          new Promise<void>((resolve) => {
            disconnectCalls += 1;
            if (disconnectCalls === 1) {
              resolveFirst = resolve;
            } else {
              resolveSecond = resolve;
            }
          }),
      ),
      signTransaction: vi.fn(),
    };
    const racing = renderUseWallet(racingManager, { autoReconnect: false });
    const raceState = racing.render();
    const firstDisconnect = raceState.disconnect();
    const secondDisconnect = raceState.disconnect();
    resolveSecond();
    await secondDisconnect;
    resolveFirst();
    await firstDisconnect;
    expect(racing.render().status).toBe('idle');
  });

  it('requires a network for signing and guards unmounted state updates', async () => {
    const walletManager: WalletManager = {
      connect: vi.fn().mockResolvedValue('GKEY'),
      disconnect: vi.fn(),
      signTransaction: vi.fn().mockResolvedValue('SIGNED_XDR'),
    };
    const missing = renderUseWallet(walletManager, { autoReconnect: false });
    let state = missing.render();
    await expect(state.signTransaction({} as Transaction)).rejects.toMatchObject({
      code: StellarErrorCode.INVALID_INPUT,
    });
    state = missing.render();
    expect(state.error?.code).toBe(StellarErrorCode.INVALID_INPUT);

    const ok = renderUseWallet(walletManager, { autoReconnect: false }, 'testnet');
    const okState = ok.render();
    await expect(okState.signTransaction({} as Transaction, 'mainnet')).resolves.toBe('SIGNED_XDR');
    expect(walletManager.signTransaction).toHaveBeenCalledWith(expect.any(Object), 'mainnet');
    expect(ok.render().error).toBeNull();

    const unmounted = renderUseWallet(walletManager, { autoReconnect: false });
    const unmountedState = unmounted.render();
    unmounted.unmount();
    await expect(unmountedState.signTransaction({} as Transaction)).rejects.toMatchObject({
      code: StellarErrorCode.INVALID_INPUT,
    });
    await expect(unmountedState.signTransaction({} as Transaction, 'testnet')).resolves.toBe(
      'SIGNED_XDR',
    );
    unmountedState.clearError();
    expect(hookRuntime.getStateUpdatesAfterUnmount()).toBe(0);
  });

  it('maps signing errors, clears them on success, and restores connected status via clearError', async () => {
    const walletManager: WalletManager = {
      connect: vi.fn().mockResolvedValue('GKEY'),
      disconnect: vi.fn().mockRejectedValue(new Error('User rejected the request')),
      signTransaction: vi
        .fn()
        .mockRejectedValueOnce(new Error('User rejected the request'))
        .mockResolvedValueOnce('SIGNED_XDR'),
    };
    const { render } = renderUseWallet(walletManager, { autoReconnect: false }, 'testnet');
    let state = render();

    await state.connect();
    state = render();
    expect(state.publicKey).toBe('GKEY');
    state.clearError();
    expect(state.status).toBe('connected');

    await expect(state.signTransaction({} as Transaction)).rejects.toMatchObject({
      code: StellarErrorCode.USER_REJECTED,
    });
    state = render();
    expect(state.error?.code).toBe(StellarErrorCode.USER_REJECTED);

    await expect(state.signTransaction({} as Transaction)).resolves.toBe('SIGNED_XDR');
    state = render();
    expect(state.error).toBeNull();

    await expect(state.disconnect()).rejects.toMatchObject({
      code: StellarErrorCode.USER_REJECTED,
    });
    state = render();
    expect(state.status).toBe('error');
    state.clearError();
    state = render();
    expect(state.status).toBe('connected');
    expect(state.error).toBeNull();
  });
});
