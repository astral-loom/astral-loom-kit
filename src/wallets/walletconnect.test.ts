import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import {
  WalletConnectAdapter,
  WalletConnectAdapterOptions,
  WalletConnectSession,
  WalletConnectSignClient,
} from './walletconnect';
import { StellarErrorCode } from '../errors';

const keypair = Keypair.random();
const publicKey = keypair.publicKey();
const metadata = { name: 'dApp', description: 'test', url: 'https://example.com', icons: [] };

function buildTransaction(passphrase: string = Networks.TESTNET): Transaction {
  return new TransactionBuilder(new Account(publicKey, '10'), {
    fee: '100',
    networkPassphrase: passphrase,
  })
    .addOperation(
      Operation.payment({
        destination: Keypair.random().publicKey(),
        asset: Asset.native(),
        amount: '1',
      }),
    )
    .setTimeout(30)
    .build();
}

function makeSession(topic = 'topic-1', key = publicKey): WalletConnectSession {
  return {
    topic,
    expiry: Math.floor(Date.now() / 1000) + 3600,
    namespaces: { stellar: { accounts: [`stellar:testnet:${key}`] } },
  };
}

function makeClient(stored: WalletConnectSession[] = []) {
  const sessions = [...stored];
  const listeners = new Map<string, Set<(args: unknown) => void>>();
  const approval = vi.fn(async () => {
    const session = makeSession('paired');
    sessions.push(session);
    return session;
  });
  const client = {
    connect: vi.fn(async () => ({ uri: 'wc:pairing-uri', approval })),
    request: vi.fn(async (): Promise<unknown> => ({ signedXDR: 'signed-xdr' })),
    disconnect: vi.fn(async ({ topic }: { topic: string }) => {
      const index = sessions.findIndex((s) => s.topic === topic);
      if (index >= 0) sessions.splice(index, 1);
    }),
    session: { getAll: () => [...sessions] },
    on: vi.fn((event: string, listener: (args: unknown) => void) => {
      const set = listeners.get(event) ?? new Set();
      listeners.set(event, set.add(listener));
    }),
    off: vi.fn((event: string, listener: (args: unknown) => void) => {
      listeners.get(event)?.delete(listener);
    }),
  };
  return {
    client,
    approval,
    sessions,
    emit: (event: string, args: unknown) => listeners.get(event)?.forEach((l) => l(args)),
    listenerCount: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
  };
}

function makeAdapter(
  client: WalletConnectAdapterOptions['client'] | WalletConnectSignClient,
  extra: Partial<WalletConnectAdapterOptions> = {},
) {
  const onDisplayUri = vi.fn();
  const adapter = new WalletConnectAdapter({
    client,
    projectId: 'project',
    metadata,
    onDisplayUri,
    ...extra,
  });
  return { adapter, onDisplayUri };
}

afterEach(() => vi.useRealTimers());

describe('WalletConnectAdapter', () => {
  it('pairs, emits the URI and resolves the CAIP-10 public key', async () => {
    const { client } = makeClient();
    const factory = vi.fn(async () => client);
    const { adapter, onDisplayUri } = makeAdapter(factory);

    await expect(adapter.connect()).resolves.toBe(publicKey);
    expect(factory).toHaveBeenCalledWith({ projectId: 'project', metadata });
    expect(onDisplayUri).toHaveBeenCalledWith('wc:pairing-uri');
    expect(client.connect).toHaveBeenCalledWith({
      requiredNamespaces: {
        stellar: { chains: ['stellar:testnet'], methods: ['stellar_signXDR'], events: [] },
      },
    });
    await expect(adapter.isConnected()).resolves.toBe(true);
  });

  it('accepts a UniversalProvider-shaped source', async () => {
    const { client } = makeClient([makeSession()]);
    const { adapter } = makeAdapter({ client });
    await expect(adapter.getPublicKey()).resolves.toBe(publicKey);
  });

  it('maps mainnet to stellar:pubnet and rejects other networks', async () => {
    const { client } = makeClient();
    const { adapter } = makeAdapter(client, { networks: ['mainnet'] });
    await expect(adapter.connect()).rejects.toMatchObject({
      message: 'WalletConnect wallet did not return a Stellar account.',
    });
    expect(client.connect).toHaveBeenCalledWith({
      requiredNamespaces: {
        stellar: { chains: ['stellar:pubnet'], methods: ['stellar_signXDR'], events: [] },
      },
    });
    expect(() => makeAdapter(client, { networks: ['futurenet'] })).toThrow(/no Stellar chain/);
  });

  it('shares one pairing between concurrent connect calls', async () => {
    const { client } = makeClient();
    const { adapter } = makeAdapter(client);
    await Promise.all([adapter.connect(), adapter.connect()]);
    expect(client.connect).toHaveBeenCalledTimes(1);
  });

  it('restores a stored session without pairing', async () => {
    const { client } = makeClient([makeSession()]);
    const { adapter, onDisplayUri } = makeAdapter(client);
    await expect(adapter.connect()).resolves.toBe(publicKey);
    expect(client.connect).not.toHaveBeenCalled();
    expect(onDisplayUri).not.toHaveBeenCalled();
  });

  it('ignores expired stored sessions', async () => {
    const { client } = makeClient([{ ...makeSession(), expiry: 1 }]);
    const { adapter } = makeAdapter(client);
    await expect(adapter.getPublicKey()).resolves.toBeNull();
  });

  it('signs through stellar_signXDR', async () => {
    const { client } = makeClient([makeSession()]);
    const { adapter } = makeAdapter(client);
    const transaction = buildTransaction();
    await expect(adapter.signTransaction(transaction, 'testnet')).resolves.toBe('signed-xdr');
    expect(client.request).toHaveBeenCalledWith({
      topic: 'topic-1',
      chainId: 'stellar:testnet',
      request: { method: 'stellar_signXDR', params: { xdr: transaction.toXDR() } },
    });
  });

  it('refuses to sign for a network the transaction or session does not match', async () => {
    const { client } = makeClient([makeSession()]);
    const { adapter } = makeAdapter(client);
    await expect(
      adapter.signTransaction(buildTransaction(Networks.PUBLIC), 'testnet'),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
    await expect(
      adapter.signTransaction(buildTransaction(Networks.PUBLIC), 'mainnet'),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
    expect(client.request).not.toHaveBeenCalled();
  });

  it.each([
    [{ code: 5000, message: 'User rejected.' }, StellarErrorCode.USER_REJECTED],
    [{ message: 'Request expired. Please try again.' }, StellarErrorCode.SIGNING_TIMEOUT],
    [{ message: "No matching key. session topic doesn't exist" }, StellarErrorCode.BAD_AUTH],
    [{ message: 'relay exploded' }, StellarErrorCode.UNKNOWN_ERROR],
  ])('maps the request error %o', async (error, code) => {
    const { client } = makeClient([makeSession()]);
    client.request.mockRejectedValueOnce(error);
    const { adapter } = makeAdapter(client);
    await expect(adapter.signTransaction(buildTransaction(), 'testnet')).rejects.toMatchObject({
      code,
    });
  });

  it('maps a rejected pairing', async () => {
    const { client, approval } = makeClient();
    approval.mockRejectedValueOnce({ code: 5000, message: 'User rejected.' });
    const { adapter } = makeAdapter(client);
    await expect(adapter.connect()).rejects.toMatchObject({
      code: StellarErrorCode.USER_REJECTED,
    });
  });

  it('expires a stale pairing and closes a late approval', async () => {
    vi.useFakeTimers();
    const { client, approval } = makeClient();
    let approve: (session: WalletConnectSession) => void = () => {};
    approval.mockImplementationOnce(() => new Promise((resolve) => (approve = resolve)));
    const { adapter } = makeAdapter(client, { pairingTimeoutMs: 1000 });

    const result = expect(adapter.connect()).rejects.toMatchObject({
      code: StellarErrorCode.SIGNING_TIMEOUT,
    });
    await vi.advanceTimersByTimeAsync(1000);
    await result;
    approve(makeSession('late'));
    await vi.advanceTimersByTimeAsync(0);
    expect(client.disconnect).toHaveBeenCalledWith(expect.objectContaining({ topic: 'late' }));
  });

  it('closes a pairing approved after disconnect()', async () => {
    const { client, approval } = makeClient();
    let approve: (session: WalletConnectSession) => void = () => {};
    approval.mockImplementationOnce(() => new Promise((resolve) => (approve = resolve)));
    const { adapter } = makeAdapter(client);

    const result = expect(adapter.connect()).rejects.toMatchObject({
      code: StellarErrorCode.ABORTED,
    });
    await vi.waitFor(() => expect(approval).toHaveBeenCalled());
    await adapter.disconnect();
    approve(makeSession('late'));
    await result;
    expect(client.disconnect).toHaveBeenCalledWith(expect.objectContaining({ topic: 'late' }));
  });

  it('closes every session and removes its listeners on disconnect', async () => {
    const { client, listenerCount } = makeClient([makeSession('a'), makeSession('b')]);
    const { adapter } = makeAdapter(client);
    await adapter.connect();
    expect(listenerCount()).toBe(3);
    await adapter.disconnect();
    expect(client.disconnect).toHaveBeenCalledTimes(2);
    expect(listenerCount()).toBe(0);
    await expect(adapter.getPublicKey()).resolves.toBeNull();
    await expect(adapter.signTransaction(buildTransaction(), 'testnet')).rejects.toMatchObject({
      code: StellarErrorCode.BAD_AUTH,
    });
  });

  it('does not restore a session the client failed to delete', async () => {
    const { client } = makeClient([makeSession()]);
    client.disconnect.mockRejectedValueOnce(new Error('relay down'));
    const { adapter } = makeAdapter(client);
    await adapter.connect();
    await adapter.disconnect();
    await expect(adapter.isConnected()).resolves.toBe(false);
  });

  it('reports wallet-side session events', async () => {
    const { client, emit, sessions, listenerCount } = makeClient([makeSession()]);
    const { adapter } = makeAdapter(client);
    const onAccountChange = vi.fn();
    const onDisconnect = vi.fn();
    adapter.onAccountChange(onAccountChange);
    adapter.onDisconnect(onDisconnect);
    await adapter.connect();

    const next = Keypair.random().publicKey();
    emit('session_update', {
      topic: 'topic-1',
      params: { namespaces: { stellar: { accounts: [`stellar:testnet:${next}`] } } },
    });
    expect(onAccountChange).toHaveBeenCalledWith(next);

    emit('session_delete', { topic: 'other' });
    expect(onDisconnect).not.toHaveBeenCalled();
    sessions.length = 0;
    emit('session_delete', { topic: 'topic-1' });
    expect(onDisconnect).toHaveBeenCalledTimes(1);
    expect(listenerCount()).toBe(0);
  });
});
