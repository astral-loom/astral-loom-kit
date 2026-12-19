import { describe, expect, it, vi } from 'vitest';
import { Account, Keypair, Networks, TransactionBuilder, Operation } from '@stellar/stellar-sdk';
import { WalletManager, WalletManagerEvent } from './manager';
import { MockWalletAdapter } from '../testing';
import { StellarErrorCode } from '../errors';

function entry(id: string, adapter = new MockWalletAdapter({ connected: false })) {
  return { id, name: id.toUpperCase(), adapter };
}

function setup() {
  const a = entry('a');
  const b = entry('b');
  const manager = new WalletManager([a, b]);
  const events: WalletManagerEvent[] = [];
  manager.subscribe((event) => events.push(event));
  const types = () => events.map((e) => `${e.type}:${e.walletId}`);
  return { a, b, manager, events, types };
}

function deferredConnect(adapter: MockWalletAdapter) {
  let resolve: () => void = () => {};
  const spy = vi
    .spyOn(adapter, 'connect')
    .mockImplementation(
      () => new Promise<string>((done) => (resolve = () => done(adapter.publicKey))),
    );
  return { spy, resolve: () => resolve() };
}

describe('WalletManager', () => {
  it('rejects duplicate and empty ids', () => {
    for (const ids of [['a', 'a'], ['']]) {
      expect(() => new WalletManager(ids.map((id) => entry(id)))).toThrow(/unique/);
    }
  });

  it('probes all wallets in parallel and tolerates a throwing one', async () => {
    const ok = entry('ok', new MockWalletAdapter());
    const off = entry('off');
    const broken = entry('broken', new MockWalletAdapter());
    vi.spyOn(broken.adapter, 'isConnected').mockRejectedValue(new Error('boom'));
    const pairing = entry('pairing');
    Object.assign(pairing.adapter, { isAvailable: async () => true });

    const manager = new WalletManager([ok, off, broken, pairing]);
    const available = await manager.detectAvailable();
    expect(available.map((w) => w.id)).toEqual(['ok', 'pairing']);
  });

  it('connects, reports state and signs', async () => {
    const { a, manager, types } = setup();
    await expect(manager.connect('a')).resolves.toBe(a.adapter.publicKey);
    expect(manager.getActiveWallet()?.id).toBe('a');
    await expect(manager.getPublicKey()).resolves.toBe(a.adapter.publicKey);

    const tx = new TransactionBuilder(new Account(a.adapter.publicKey, '1'), {
      fee: '100',
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(Operation.manageData({ name: 'k', value: 'v' }))
      .setTimeout(30)
      .build();
    await expect(manager.signTransaction(tx, 'testnet')).resolves.toEqual(expect.any(String));
    expect(types()).toEqual(['connect:a']);
  });

  it('disconnects the prior wallet before connecting the next', async () => {
    const { a, b, manager, types } = setup();
    await manager.connect('a');
    const order: string[] = [];
    vi.spyOn(a.adapter, 'disconnect').mockImplementation(async () => {
      await new Promise((done) => setTimeout(done, 5));
      order.push('a disconnected');
    });
    const connectB = b.adapter.connect.bind(b.adapter);
    vi.spyOn(b.adapter, 'connect').mockImplementation(async () => {
      order.push('b connecting');
      return connectB();
    });
    await manager.connect('b');
    expect(order).toEqual(['a disconnected', 'b connecting']);
    expect(types()).toEqual(['connect:a', 'disconnect:a', 'connect:b']);
  });

  it('lets the latest connect win and disconnects the loser', async () => {
    const { a, b, manager, types } = setup();
    const slow = deferredConnect(a.adapter);
    const first = expect(manager.connect('a')).rejects.toMatchObject({
      code: StellarErrorCode.ABORTED,
    });
    await vi.waitFor(() => expect(slow.spy).toHaveBeenCalled());
    await manager.connect('b');
    slow.resolve();
    await first;
    expect(manager.getActiveWallet()?.id).toBe('b');
    expect(a.adapter.wasCalled('disconnect')).toBe(true);
    expect(types()).toEqual(['connect:b']);
    expect(b.adapter.wasCalled('disconnect')).toBe(false);
  });

  it('shares one request between concurrent connects to the same wallet', async () => {
    const { a, manager } = setup();
    await Promise.all([manager.connect('a'), manager.connect('a')]);
    expect(a.adapter.callCount('connect')).toBe(1);
  });

  it('cancels a pending connect on disconnect', async () => {
    const { a, manager } = setup();
    const slow = deferredConnect(a.adapter);
    const pending = expect(manager.connect('a')).rejects.toMatchObject({
      code: StellarErrorCode.ABORTED,
    });
    await vi.waitFor(() => expect(slow.spy).toHaveBeenCalled());
    await manager.disconnect();
    slow.resolve();
    await pending;
    expect(manager.getActiveWallet()).toBeNull();
    expect(a.adapter.wasCalled('disconnect')).toBe(true);
  });

  it('emits mapped errors', async () => {
    const { a, manager, events, types } = setup();
    a.adapter.rejectNext('connect', new Error('User rejected the request'));
    await expect(manager.connect('a')).rejects.toMatchObject({
      code: StellarErrorCode.USER_REJECTED,
    });
    await expect(manager.connect('nope')).rejects.toMatchObject({
      code: StellarErrorCode.INVALID_INPUT,
    });
    await expect(manager.signTransaction({} as never, 'testnet')).rejects.toMatchObject({
      code: StellarErrorCode.BAD_AUTH,
    });
    expect(types()).toEqual(['error:a', 'error:nope', 'error:null']);
    expect(events).toHaveLength(3);
  });

  it('still switches when the prior disconnect fails', async () => {
    const { a, manager, types } = setup();
    await manager.connect('a');
    a.adapter.rejectNext('disconnect');
    await manager.connect('b');
    expect(types()).toEqual(['connect:a', 'error:a', 'disconnect:a', 'connect:b']);
  });

  it('emits accountChanged from polling and from adapter events', async () => {
    const adapter = new MockWalletAdapter();
    let change: (key: string | null) => void = () => {};
    let drop: () => void = () => {};
    const unbind = vi.fn();
    Object.assign(adapter, {
      onAccountChange: (listener: typeof change) => {
        change = listener;
        return unbind;
      },
      onDisconnect: (listener: typeof drop) => {
        drop = listener;
        return { unsubscribe: unbind };
      },
    });
    const manager = new WalletManager([entry('a', adapter)]);
    const listener = vi.fn();
    manager.subscribe(listener);
    await manager.connect('a');

    const polled = Keypair.random().publicKey();
    vi.spyOn(adapter, 'getPublicKey').mockResolvedValue(polled);
    await manager.getPublicKey();
    expect(listener).toHaveBeenLastCalledWith({
      type: 'accountChanged',
      walletId: 'a',
      publicKey: polled,
    });

    const pushed = Keypair.random().publicKey();
    change(pushed);
    expect(listener).toHaveBeenLastCalledWith({
      type: 'accountChanged',
      walletId: 'a',
      publicKey: pushed,
    });

    drop();
    expect(listener).toHaveBeenLastCalledWith({ type: 'disconnect', walletId: 'a' });
    expect(manager.getActiveWallet()).toBeNull();
    expect(unbind).toHaveBeenCalledTimes(2);
  });

  it('unsubscribes and isolates throwing listeners', async () => {
    const { manager, events } = setup();
    const listener = vi.fn(() => {
      throw new Error('bad listener');
    });
    const unsubscribe = manager.subscribe(listener);
    await manager.connect('a');
    unsubscribe();
    await manager.disconnect();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(events).toHaveLength(2);
  });
});
