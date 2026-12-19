import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StellarKitError } from '../errors';

// Lightweight synchronous React hook harness for unit-testing StellarProvider without
// requiring react/react-dom as devDependencies.
const harness = vi.hoisted(() => ({
  currentContextValue: null as unknown,
  stateSlots: [] as unknown[],
  stateIndex: 0,
  effectCleanups: [] as Array<() => void>,
}));

vi.mock('react', () => ({
  createContext: (defaultValue: unknown) => {
    harness.currentContextValue = defaultValue;
    return {
      Provider: ({ value, children }: { value: unknown; children?: unknown }) => {
        harness.currentContextValue = value;
        return { type: 'Provider', props: { value, children }, key: null };
      },
      displayName: undefined,
    };
  },
  useContext: () => harness.currentContextValue,
  useState: <S>(initial: S | (() => S)) => {
    const idx = harness.stateIndex++;
    if (!(idx in harness.stateSlots)) {
      harness.stateSlots[idx] = typeof initial === 'function' ? (initial as () => S)() : initial;
    }
    const setState = (next: S | ((prev: S) => S)) => {
      harness.stateSlots[idx] =
        typeof next === 'function' ? (next as (prev: S) => S)(harness.stateSlots[idx] as S) : next;
    };
    return [harness.stateSlots[idx], setState];
  },
  useMemo: <T>(factory: () => T) => factory(),
  useCallback: <T>(fn: T) => fn,
  useRef: <T>(initial: T) => ({ current: initial }),
  useEffect: (effect: () => void | (() => void)) => {
    const cleanup = effect();
    if (typeof cleanup === 'function') {
      harness.effectCleanups.push(cleanup);
    }
  },
  createElement: (
    type: (props: Record<string, unknown>) => unknown,
    props: Record<string, unknown> | null,
    ...children: unknown[]
  ) => {
    const mergedProps = { ...(props ?? {}), children };
    if (typeof type === 'function') {
      return type(mergedProps);
    }
    return { type, props: mergedProps, key: null };
  },
}));

import { StellarProvider, useStellarContext, type WalletManagerLike } from './StellarProvider';

function resetHookState() {
  harness.currentContextValue = null;
  harness.stateSlots = [];
  harness.stateIndex = 0;
  harness.effectCleanups = [];
}

function unmount() {
  for (const cleanup of harness.effectCleanups) {
    cleanup();
  }
  harness.effectCleanups = [];
}

describe('StellarProvider & useStellarContext', () => {
  beforeEach(() => {
    resetHookState();
  });

  it('throws a clear StellarKitError when useStellarContext is called outside StellarProvider', () => {
    expect(() => useStellarContext()).toThrow(StellarKitError);
    expect(() => useStellarContext()).toThrow(
      'useStellarContext must be used within a <StellarProvider>.',
    );
  });

  it('initializes network, horizonServer, sorobanServer, and walletManager', () => {
    const unsubscribeSpy = vi.fn();
    const walletManager: WalletManagerLike = {
      subscribe: vi.fn(() => unsubscribeSpy),
      onNetworkChange: vi.fn(),
    };
    const onWalletEvent = vi.fn();

    StellarProvider({
      network: 'testnet',
      walletManager,
      onWalletEvent,
    });

    const ctx = useStellarContext();
    expect(ctx.network).toBe('testnet');
    expect(ctx.horizonServer).toBeDefined();
    expect(ctx.sorobanServer).toBeDefined();
    expect(ctx.walletManager).toBe(walletManager);
    expect(walletManager.subscribe).toHaveBeenCalledWith(onWalletEvent);

    // Unmount cleans up wallet subscription
    unmount();
    expect(unsubscribeSpy).toHaveBeenCalledTimes(1);
  });

  it('switches networks and notifies onNetworkChange and walletManager', () => {
    const onNetworkChange = vi.fn();
    const walletOnNetworkChange = vi.fn();
    const walletManager: WalletManagerLike = {
      onNetworkChange: walletOnNetworkChange,
    };

    StellarProvider({
      network: 'testnet',
      walletManager,
      onNetworkChange,
    });

    const initialCtx = useStellarContext();
    expect(initialCtx.network).toBe('testnet');

    initialCtx.setNetwork('mainnet');
    expect(onNetworkChange).toHaveBeenCalledWith(
      'mainnet',
      expect.objectContaining({ name: 'mainnet' }),
    );
    expect(walletOnNetworkChange).toHaveBeenCalledWith('mainnet');

    // Re-render with updated state
    harness.stateIndex = 0;
    StellarProvider({
      network: 'mainnet',
      walletManager,
      onNetworkChange,
    });
    const updatedCtx = useStellarContext();
    expect(updatedCtx.network).toBe('mainnet');
    expect(updatedCtx.horizonServer).not.toBe(initialCtx.horizonServer);
    expect(updatedCtx.sorobanServer).not.toBe(initialCtx.sorobanServer);
  });
});
