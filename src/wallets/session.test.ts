import { afterEach, describe, expect, it, vi } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import { StorageLike, WalletSessionStore } from './session';
import { WalletManager } from './manager';
import { MockWalletAdapter } from '../testing';
import { StellarErrorCode } from '../errors';

const KEY = 'astral-loom:wallet-session';
const publicKey = Keypair.random().publicKey();

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

function throwingStorage(): StorageLike {
  const fail = (): never => {
    throw Object.assign(new Error('blocked'), { name: 'SecurityError' });
  };
  return { getItem: fail, setItem: fail, removeItem: fail };
}

async function connectedOnce(ttlMs?: number) {
  const storage = memoryStorage();
  const sessionStore = new WalletSessionStore(ttlMs ? { storage, ttlMs } : { storage });
  const adapter = new MockWalletAdapter();
  const wallets = [{ id: 'mock', name: 'Mock', adapter }];
  await new WalletManager(wallets, { sessionStore }).connect('mock');
  adapter.resetCalls();
  // A new manager stands in for a page reload.
  const manager = new WalletManager(wallets, { sessionStore });
  return { storage, sessionStore, adapter, manager, wallets };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('WalletSessionStore', () => {
  it('round-trips only the public session fields', () => {
    const storage = memoryStorage();
    const store = new WalletSessionStore({ storage, ttlMs: 1000 });
    const input = { walletId: 'a', publicKey, network: 'testnet', secret: 'do-not-store' };
    expect(store.save(input)).toBe(true);
    const session = store.load();
    expect(session).toEqual({
      walletId: 'a',
      publicKey,
      network: 'testnet',
      connectedAt: expect.any(Number),
      expiresAt: expect.any(Number),
    });
    expect(session!.expiresAt - session!.connectedAt).toBe(1000);
    expect(storage.data.get(KEY)).not.toContain('do-not-store');
  });

  it('refuses to store a secret key or an empty id', () => {
    const storage = memoryStorage();
    const store = new WalletSessionStore({ storage });
    for (const bad of [
      { walletId: 'a', publicKey: Keypair.random().secret(), network: 'testnet' },
      { walletId: '', publicKey, network: 'testnet' },
    ]) {
      expect(() => store.save(bad)).toThrowError(
        expect.objectContaining({ code: StellarErrorCode.INVALID_INPUT }),
      );
    }
    expect(storage.data.size).toBe(0);
    expect(() => new WalletSessionStore({ ttlMs: 0 })).toThrow(/ttlMs/);
  });

  it('clears expired and corrupted records', () => {
    vi.useFakeTimers();
    const storage = memoryStorage();
    const store = new WalletSessionStore({ storage, ttlMs: 1000 });
    store.save({ walletId: 'a', publicKey, network: 'testnet' });
    vi.advanceTimersByTime(1000);
    expect(store.load()).toBeNull();
    expect(storage.data.size).toBe(0);

    for (const raw of ['{', 'null', '{"walletId":"a"}']) {
      storage.data.set(KEY, raw);
      expect(store.load()).toBeNull();
      expect(storage.data.size).toBe(0);
    }
  });

  it('is a no-op without a browser and when storage is blocked', () => {
    const session = { walletId: 'a', publicKey, network: 'testnet' };
    const server = new WalletSessionStore();
    expect(server.save(session)).toBe(false);
    expect(server.load()).toBeNull();

    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', undefined);
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: throwingStorage().getItem as () => never,
    });
    expect(new WalletSessionStore().save(session)).toBe(false);

    const blocked = new WalletSessionStore({ storage: throwingStorage() });
    expect(blocked.save(session)).toBe(false);
    expect(blocked.load()).toBeNull();
    expect(() => blocked.clear()).not.toThrow();
  });
});

describe('WalletManager.autoReconnect', () => {
  it('restores silently without calling connect or extending the TTL', async () => {
    const { storage, adapter, manager } = await connectedOnce();
    const stored = storage.data.get(KEY);
    const listener = vi.fn();
    manager.subscribe(listener);

    await expect(manager.autoReconnect()).resolves.toBe(adapter.publicKey);
    expect(manager.getActiveWallet()?.id).toBe('mock');
    expect(adapter.wasCalled('connect')).toBe(false);
    expect(storage.data.get(KEY)).toBe(stored);
    expect(listener).toHaveBeenCalledWith({
      type: 'connect',
      walletId: 'mock',
      publicKey: adapter.publicKey,
    });
  });

  it('keeps the record while the wallet is not ready', async () => {
    const { storage, adapter, manager } = await connectedOnce();
    adapter.setConnected(false);
    await expect(manager.autoReconnect()).resolves.toBeNull();
    expect(storage.data.size).toBe(1);
  });

  it('clears a session for another account', async () => {
    const { storage, adapter, manager } = await connectedOnce();
    vi.spyOn(adapter, 'getPublicKey').mockResolvedValue(publicKey);
    await expect(manager.autoReconnect()).resolves.toBeNull();
    expect(manager.getActiveWallet()).toBeNull();
    expect(storage.data.size).toBe(0);
  });

  it('clears a session for another network or an unknown wallet', async () => {
    const first = await connectedOnce();
    const mainnet = new WalletManager(first.wallets, {
      sessionStore: first.sessionStore,
      network: 'mainnet',
    });
    await expect(mainnet.autoReconnect()).resolves.toBeNull();
    expect(first.storage.data.size).toBe(0);

    const second = await connectedOnce();
    const empty = new WalletManager([], { sessionStore: second.sessionStore });
    await expect(empty.autoReconnect()).resolves.toBeNull();
    expect(second.storage.data.size).toBe(0);
  });

  it('reports adapter failures as mapped errors', async () => {
    const { adapter, manager } = await connectedOnce();
    const listener = vi.fn();
    manager.subscribe(listener);
    adapter.rejectNext('getPublicKey', new Error('User rejected the request'));
    await expect(manager.autoReconnect()).resolves.toBeNull();
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'error',
        error: expect.objectContaining({ code: StellarErrorCode.USER_REJECTED }),
      }),
    );
  });

  it('yields to an explicit disconnect made while restoring', async () => {
    const { adapter, manager } = await connectedOnce();
    adapter.setLatency({ getPublicKey: 5 });
    const restoring = manager.autoReconnect();
    await manager.disconnect();
    await expect(restoring).resolves.toBeNull();
    expect(manager.getActiveWallet()).toBeNull();
  });

  it('clears the record on disconnect', async () => {
    const { storage, manager } = await connectedOnce();
    await manager.autoReconnect();
    await manager.disconnect();
    expect(storage.data.size).toBe(0);
  });
});
