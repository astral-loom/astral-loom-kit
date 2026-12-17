import { describe, expect, it, vi } from 'vitest';
import { StellarErrorCode, StellarKitError } from '../errors';
import { WalletAdapter } from '../wallets';
import { createStellarStore } from './store';

function createMockAdapter(overrides: Partial<WalletAdapter> = {}): WalletAdapter {
  return {
    connect: vi.fn().mockResolvedValue('GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF'),
    getPublicKey: vi
      .fn()
      .mockResolvedValue('GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF'),
    signTransaction: vi.fn().mockResolvedValue('AAAA_SIGNED_XDR'),
    isConnected: vi.fn().mockResolvedValue(true),
    disconnect: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('createStellarStore', () => {
  it('initializes with default testnet snapshot and maintains referential stability', () => {
    const store = createStellarStore();
    const first = store.getSnapshot();
    const second = store.getSnapshot();

    expect(first).toBe(second);
    expect(first.network).toBe('testnet');
    expect(first.wallet.status).toBe('disconnected');
    expect(first.wallet.publicKey).toBeNull();
    expect(first.transactions).toEqual([]);
    expect(Object.isFrozen(first)).toBe(true);
    expect(Object.isFrozen(first.wallet)).toBe(true);
    expect(Object.isFrozen(first.transactions)).toBe(true);
  });

  it('switches networks, notifies subscribers, and avoids redundant updates on no-op', () => {
    const store = createStellarStore({ network: 'testnet' });
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    const before = store.getSnapshot();
    store.setNetwork('testnet');
    expect(store.getSnapshot()).toBe(before);
    expect(listener).not.toHaveBeenCalled();

    store.setNetwork('mainnet');
    const after = store.getSnapshot();
    expect(after).not.toBe(before);
    expect(after.network).toBe('mainnet');
    expect(after.networkConfig.name).toBe('mainnet');
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
    store.setNetwork('futurenet');
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().network).toBe('futurenet');
  });

  it('maps invalid network configuration errors to StellarKitError', () => {
    const store = createStellarStore();
    expect(() => store.setNetwork('testnet', { url: 'http://insecure.local' })).toThrow(
      StellarKitError,
    );
  });

  it('handles wallet connect, disconnect, and error mapping', async () => {
    const adapter = createMockAdapter();
    const store = createStellarStore({ adapter });
    const phases: string[] = [];
    store.subscribe(() => {
      phases.push(store.getSnapshot().wallet.status);
    });

    const pubkey = await store.connectWallet();
    expect(pubkey).toBe('GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF');
    expect(phases).toEqual(['connecting', 'connected']);
    expect(store.getSnapshot().wallet.publicKey).toBe(pubkey);

    await store.disconnectWallet();
    expect(store.getSnapshot().wallet.status).toBe('disconnected');
    expect(store.getSnapshot().wallet.publicKey).toBeNull();
    expect(adapter.disconnect).toHaveBeenCalledTimes(1);
  });

  it('transitions to error state with mapped StellarKitError on user rejection or missing adapter', async () => {
    const emptyStore = createStellarStore();
    await expect(emptyStore.connectWallet()).rejects.toMatchObject({
      code: StellarErrorCode.WALLET_NOT_INSTALLED,
    });
    expect(emptyStore.getSnapshot().wallet.status).toBe('error');

    const rejectingAdapter = createMockAdapter({
      connect: vi.fn().mockRejectedValue(new Error('User rejected access request')),
    });
    const store = createStellarStore();
    await expect(store.connectWallet(rejectingAdapter)).rejects.toMatchObject({
      code: StellarErrorCode.USER_REJECTED,
    });
    expect(store.getSnapshot().wallet.status).toBe('error');
    expect(store.getSnapshot().wallet.error?.code).toBe(StellarErrorCode.USER_REJECTED);
  });

  it('tracks and updates transactions immutably and rejects empty hashes', () => {
    const store = createStellarStore({ network: 'testnet' });
    const listener = vi.fn();
    store.subscribe(listener);

    expect(() => store.trackTransaction({ hash: '   ' })).toThrow(StellarKitError);

    const created = store.trackTransaction({ hash: 'tx-hash-1' });
    expect(created.status).toBe('pending');
    expect(created.network).toBe('testnet');
    expect(listener).toHaveBeenCalledTimes(1);

    const snapBeforeNoop = store.getSnapshot();
    store.trackTransaction({ hash: 'tx-hash-1', status: 'pending' });
    expect(store.getSnapshot()).toBe(snapBeforeNoop);
    expect(listener).toHaveBeenCalledTimes(1);

    const updated = store.trackTransaction({
      hash: 'tx-hash-1',
      status: 'success',
      ledger: 12345,
    });
    expect(updated.status).toBe('success');
    expect(updated.ledger).toBe(12345);
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('isolates subscribers when one unsubscribes during notification', () => {
    const store = createStellarStore();
    const second = vi.fn();
    let unsubscribeSecond: (() => void) | null = null;

    store.subscribe(() => {
      unsubscribeSecond?.();
    });
    unsubscribeSecond = store.subscribe(second);

    store.setNetwork('mainnet');
    expect(second).not.toHaveBeenCalled();
  });
});
