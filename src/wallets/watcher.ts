import type { NetworkName } from '../network';
import type { WalletAdapter } from './adapters';

export type WalletWatcherUnsubscribe = () => void;

export type WalletChangeListener<T> = (value: T) => void;

type ListenerRegistrar<T> = (
  listener: WalletChangeListener<T>,
) => WalletWatcherUnsubscribe | { unsubscribe: () => void } | void;

/**
 * Optional wallet capabilities used by the watcher. Adapters may implement
 * native change events or a network query; the watcher falls back to polling.
 */
export interface WatchableWalletAdapter extends WalletAdapter {
  getNetwork?(): Promise<NetworkName | string | null> | NetworkName | string | null;
  onAccountChange?: ListenerRegistrar<string | null>;
  onNetworkChange?: ListenerRegistrar<NetworkName | string>;
  onDisconnect?: ListenerRegistrar<void>;
}

export interface WalletWatcherOptions {
  /** Polling interval in milliseconds. Defaults to 15000ms. */
  intervalMs?: number;
  onAccountChange?: (publicKey: string | null) => void;
  onNetworkChange?: (network: NetworkName | string) => void;
  onDisconnect?: () => void;
}

export interface WalletWatcher {
  start(): void;
  stop(): void;
  isRunning(): boolean;
}

interface WatchableDocument {
  visibilityState?: string;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

function getDocument(): WatchableDocument | undefined {
  return (globalThis as { document?: WatchableDocument }).document;
}

function normalizeUnsubscribe(
  handle: WalletWatcherUnsubscribe | { unsubscribe: () => void } | void,
): WalletWatcherUnsubscribe {
  if (typeof handle === 'function') {
    return handle;
  }
  if (handle && typeof handle.unsubscribe === 'function') {
    return () => handle.unsubscribe();
  }
  return () => {};
}

/**
 * Watches a wallet adapter for account, network, and disconnect changes.
 * Uses native adapter events when available, otherwise falls back to a
 * visibility-aware polling timer. `stop()` releases all timers and listeners.
 */
export function createWalletWatcher(
  adapter: WalletAdapter,
  options: WalletWatcherOptions = {},
): WalletWatcher {
  const intervalMs = options.intervalMs ?? 15_000;
  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    throw new Error('intervalMs must be a positive number of milliseconds.');
  }

  const watchable = adapter as WatchableWalletAdapter;
  let running = false;
  let intervalHandle: ReturnType<typeof setInterval> | undefined;
  let unsubscribers: WalletWatcherUnsubscribe[] = [];
  let visibilityListener: (() => void) | undefined;

  let accountBaselineSet = false;
  let networkBaselineSet = false;
  let lastPublicKey: string | null = null;
  let lastNetwork: NetworkName | string | null = null;

  const reportAccount = (publicKey: string | null): void => {
    if (!accountBaselineSet) {
      accountBaselineSet = true;
      lastPublicKey = publicKey;
      return;
    }
    if (publicKey === lastPublicKey) {
      return;
    }
    const previous = lastPublicKey;
    lastPublicKey = publicKey;
    if (publicKey === null && previous !== null) {
      options.onDisconnect?.();
      options.onAccountChange?.(null);
      return;
    }
    options.onAccountChange?.(publicKey);
  };

  const reportNetwork = (network: NetworkName | string | null): void => {
    if (network === null) {
      return;
    }
    if (!networkBaselineSet) {
      networkBaselineSet = true;
      lastNetwork = network;
      return;
    }
    if (network === lastNetwork) {
      return;
    }
    lastNetwork = network;
    options.onNetworkChange?.(network);
  };

  const poll = async (): Promise<void> => {
    if (!running) {
      return;
    }
    try {
      const publicKey = await adapter.getPublicKey();
      if (!running) {
        return;
      }
      reportAccount(publicKey);
    } catch {
      // A transient wallet read failure must not break the watcher loop.
    }
    try {
      if (typeof watchable.getNetwork === 'function') {
        const network = await watchable.getNetwork();
        if (!running) {
          return;
        }
        reportNetwork(network);
      }
    } catch {
      // Ignore transient network query failures.
    }
  };

  const startPollingTimer = (): void => {
    if (!running || intervalHandle !== undefined) {
      return;
    }
    intervalHandle = setInterval(() => {
      const doc = getDocument();
      if (doc && doc.visibilityState === 'hidden') {
        return;
      }
      void poll();
    }, intervalMs);
  };

  const stopPollingTimer = (): void => {
    if (intervalHandle !== undefined) {
      clearInterval(intervalHandle);
      intervalHandle = undefined;
    }
  };

  const onVisibilityChange = (): void => {
    if (!running) {
      return;
    }
    const doc = getDocument();
    if (doc?.visibilityState === 'hidden') {
      stopPollingTimer();
    } else {
      void poll();
      startPollingTimer();
    }
  };

  const start = (): void => {
    if (running) {
      return;
    }
    running = true;
    accountBaselineSet = false;
    networkBaselineSet = false;
    lastPublicKey = null;
    lastNetwork = null;
    unsubscribers = [];

    const hasNativeEvents =
      typeof watchable.onAccountChange === 'function' ||
      typeof watchable.onNetworkChange === 'function' ||
      typeof watchable.onDisconnect === 'function';

    if (hasNativeEvents) {
      if (typeof watchable.onAccountChange === 'function') {
        const handle = watchable.onAccountChange((publicKey) => {
          if (!running) {
            return;
          }
          reportAccount(publicKey);
        });
        unsubscribers.push(normalizeUnsubscribe(handle));
      }
      if (typeof watchable.onNetworkChange === 'function') {
        const handle = watchable.onNetworkChange((network) => {
          if (!running) {
            return;
          }
          reportNetwork(network);
        });
        unsubscribers.push(normalizeUnsubscribe(handle));
      }
      if (typeof watchable.onDisconnect === 'function') {
        const handle = watchable.onDisconnect(() => {
          if (!running) {
            return;
          }
          lastPublicKey = null;
          options.onDisconnect?.();
        });
        unsubscribers.push(normalizeUnsubscribe(handle));
      }
      return;
    }

    const doc = getDocument();
    if (doc && typeof doc.addEventListener === 'function') {
      visibilityListener = onVisibilityChange;
      doc.addEventListener('visibilitychange', visibilityListener);
    }

    if (doc?.visibilityState === 'hidden') {
      // Stay paused until the document becomes visible.
      void poll();
      return;
    }

    void poll();
    startPollingTimer();
  };

  const stop = (): void => {
    if (!running) {
      return;
    }
    running = false;
    stopPollingTimer();
    const doc = getDocument();
    if (doc && visibilityListener && typeof doc.removeEventListener === 'function') {
      doc.removeEventListener('visibilitychange', visibilityListener);
    }
    visibilityListener = undefined;
    const pending = unsubscribers;
    unsubscribers = [];
    for (const unsubscribe of pending) {
      try {
        unsubscribe();
      } catch {
        // Ensure every unsubscribe runs even if one throws.
      }
    }
  };

  return {
    start,
    stop,
    isRunning: () => running,
  };
}
