import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import type { WalletAdapter } from './adapters';
import { createWalletWatcher, type WatchableWalletAdapter } from './watcher';

function createAdapter(overrides: Partial<WatchableWalletAdapter> = {}): WalletAdapter {
  return {
    connect: vi.fn(),
    getPublicKey: vi.fn().mockResolvedValue(null),
    signTransaction: vi.fn(),
    isConnected: vi.fn(),
    ...overrides,
  } as WalletAdapter;
}

describe('createWalletWatcher', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('fires account and network callbacks once per real transition and cleans timers on stop', async () => {
    let publicKey: string | null = 'GAAA';
    let network: string | null = 'testnet';
    const adapter = createAdapter({
      getPublicKey: vi.fn(async () => publicKey),
      getNetwork: vi.fn(async () => network),
    } as Partial<WatchableWalletAdapter>);

    const onAccountChange = vi.fn();
    const onNetworkChange = vi.fn();
    const onDisconnect = vi.fn();
    const watcher = createWalletWatcher(adapter, {
      intervalMs: 100,
      onAccountChange,
      onNetworkChange,
      onDisconnect,
    });

    watcher.start();
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(onAccountChange).not.toHaveBeenCalled();
    expect(onNetworkChange).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(100);
    expect(onAccountChange).not.toHaveBeenCalled();

    publicKey = 'GBBB';
    await vi.advanceTimersByTimeAsync(100);
    expect(onAccountChange).toHaveBeenCalledTimes(1);
    expect(onAccountChange).toHaveBeenCalledWith('GBBB');

    await vi.advanceTimersByTimeAsync(100);
    expect(onAccountChange).toHaveBeenCalledTimes(1);

    network = 'mainnet';
    await vi.advanceTimersByTimeAsync(100);
    expect(onNetworkChange).toHaveBeenCalledTimes(1);
    expect(onNetworkChange).toHaveBeenCalledWith('mainnet');

    publicKey = null;
    await vi.advanceTimersByTimeAsync(100);
    expect(onDisconnect).toHaveBeenCalledTimes(1);

    watcher.stop();
    expect(watcher.isRunning()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('prefers native adapter event subscriptions and unsubscribes on stop', () => {
    let accountListener: ((key: string | null) => void) | undefined;
    const unsubscribe = vi.fn();
    const adapter = createAdapter({
      onAccountChange: vi.fn((listener: (key: string | null) => void) => {
        accountListener = listener;
        return unsubscribe;
      }),
      getPublicKey: vi.fn(async () => 'GAAA'),
    } as Partial<WatchableWalletAdapter>);

    const onAccountChange = vi.fn();
    const watcher = createWalletWatcher(adapter, { intervalMs: 100, onAccountChange });
    watcher.start();

    expect(vi.getTimerCount()).toBe(0);
    accountListener?.('GAAA');
    accountListener?.('GAAA');
    accountListener?.('GBBB');
    expect(onAccountChange).toHaveBeenCalledTimes(1);
    expect(onAccountChange).toHaveBeenCalledWith('GBBB');

    watcher.stop();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('pauses polling while the document is hidden and resumes on visibility change', async () => {
    const doc = {
      visibilityState: 'hidden' as string,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal('document', doc);

    let publicKey = 'GAAA';
    const adapter = createAdapter({
      getPublicKey: vi.fn(async () => publicKey),
    });

    const onAccountChange = vi.fn();
    const watcher = createWalletWatcher(adapter, { intervalMs: 100, onAccountChange });
    watcher.start();

    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(100);
    expect(adapter.getPublicKey).toHaveBeenCalledTimes(1);

    const visibilityListener = doc.addEventListener.mock.calls[0]?.[1] as () => void;
    doc.visibilityState = 'visible';
    visibilityListener();
    expect(vi.getTimerCount()).toBe(1);

    publicKey = 'GBBB';
    await vi.advanceTimersByTimeAsync(100);
    expect(onAccountChange).toHaveBeenCalledWith('GBBB');

    doc.visibilityState = 'hidden';
    visibilityListener();
    expect(vi.getTimerCount()).toBe(0);

    watcher.stop();
    expect(doc.removeEventListener).toHaveBeenCalledWith('visibilitychange', visibilityListener);
    expect(vi.getTimerCount()).toBe(0);
    vi.unstubAllGlobals();
  });
});
