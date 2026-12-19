import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { XBullAdapter, XBullSDK } from './xbull';
import type { NetworkName } from '../network';
import { StellarErrorCode, StellarKitError } from '../errors';

function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
function buildTransaction(passphrase: string): Transaction {
  return new TransactionBuilder(new Account(Keypair.random().publicKey(), '10'), {
    fee: '100',
    networkPassphrase: passphrase,
  })
    .addOperation(
      Operation.payment({
        destination: Keypair.random().publicKey(),
        asset: Asset.native(),
        amount: '15',
      }),
    )
    .setTimeout(180)
    .build();
}

describe('XBullAdapter', () => {
  let adapter: XBullAdapter;
  let mockSdk: {
    connect: ReturnType<typeof vi.fn>;
    getPublicKey: ReturnType<typeof vi.fn>;
    signXDR: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    adapter = new XBullAdapter();
    mockSdk = {
      connect: vi.fn(),
      getPublicKey: vi.fn(),
      signXDR: vi.fn(),
    };
    vi.stubGlobal('xBullSDK', mockSdk as unknown as XBullSDK);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('reports availability via isConnected()', async () => {
    await expect(adapter.isConnected()).resolves.toBe(true);
    vi.stubGlobal('xBullSDK', undefined);
    await expect(adapter.isConnected()).resolves.toBe(false);
  });

  it('connects and returns the public key (direct or via getPublicKey fallback)', async () => {
    const pubkey = Keypair.random().publicKey();
    mockSdk.connect.mockResolvedValueOnce(pubkey);

    await expect(adapter.connect()).resolves.toBe(pubkey);
    expect(mockSdk.connect).toHaveBeenCalledWith({
      canRequestPublicKey: true,
      canRequestSign: true,
    });

    const pubkey2 = Keypair.random().publicKey();
    mockSdk.connect.mockResolvedValueOnce(undefined);
    mockSdk.getPublicKey.mockResolvedValueOnce(pubkey2);
    await expect(adapter.connect()).resolves.toBe(pubkey2);
  });

  it('rejects with WALLET_NOT_INSTALLED when xBullSDK is missing', async () => {
    vi.stubGlobal('xBullSDK', undefined);

    await expect(adapter.connect()).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof StellarKitError && err.code === StellarErrorCode.WALLET_NOT_INSTALLED,
    );
  });

  it('falls back to getPublicKey when connect returns an empty string and rejects missing keys', async () => {
    const pubkey = Keypair.random().publicKey();
    mockSdk.connect.mockResolvedValueOnce('');
    mockSdk.getPublicKey.mockResolvedValueOnce(pubkey);
    await expect(adapter.connect()).resolves.toBe(pubkey);

    mockSdk.connect.mockResolvedValueOnce('');
    mockSdk.getPublicKey.mockResolvedValueOnce('');
    await expect(adapter.connect()).rejects.toMatchObject({
      code: StellarErrorCode.UNKNOWN_ERROR,
      message: 'xBull did not return a public key.',
    });
  });

  it('returns null for empty keys and falls back to the cached key when getPublicKey throws', async () => {
    mockSdk.getPublicKey.mockResolvedValueOnce('');
    await expect(adapter.getPublicKey()).resolves.toBeNull();

    const pubkey = Keypair.random().publicKey();
    mockSdk.connect.mockResolvedValueOnce(pubkey);
    await adapter.connect();

    mockSdk.getPublicKey.mockRejectedValueOnce(new Error('Extension disconnected'));
    await expect(adapter.getPublicKey()).resolves.toBe(pubkey);

    adapter.disconnect();
    mockSdk.getPublicKey.mockRejectedValueOnce(new Error('Extension disconnected'));
    await expect(adapter.getPublicKey()).resolves.toBeNull();
  });

  it('maps user rejection errors cleanly', async () => {
    mockSdk.connect.mockRejectedValueOnce(new Error('User rejected the request'));

    await expect(adapter.connect()).rejects.toMatchObject({
      code: StellarErrorCode.USER_REJECTED,
    });
  });

  it('returns public key via getPublicKey() and clears cached state on disconnect()', async () => {
    const pubkey = Keypair.random().publicKey();
    mockSdk.getPublicKey.mockResolvedValueOnce(pubkey);
    await expect(adapter.getPublicKey()).resolves.toBe(pubkey);

    adapter.disconnect();
    vi.stubGlobal('xBullSDK', undefined);
    await expect(adapter.getPublicKey()).resolves.toBeNull();
  });

  it('signs a transaction and forwards the official network passphrase', async () => {
    const signer = Keypair.random();
    const tx = buildTransaction(Networks.TESTNET);

    mockSdk.signXDR.mockImplementationOnce(async (xdr: string, opts?: { network?: string }) => {
      const parsed = TransactionBuilder.fromXDR(xdr, opts?.network ?? Networks.TESTNET);
      parsed.sign(signer);
      return parsed.toXDR();
    });

    const signedXdr = await adapter.signTransaction(tx, 'testnet');
    expect(mockSdk.signXDR).toHaveBeenCalledWith(tx.toXDR(), {
      network: Networks.TESTNET,
    });

    const parsed = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
    expect(parsed.signatures).toHaveLength(1);
    expect(signer.verify(parsed.hash(), getTestItem(parsed.signatures, 0).signature)).toBe(true);
  });

  it('rejects signTransaction when xBull is missing or network is unknown', async () => {
    const tx = buildTransaction(Networks.TESTNET);
    await expect(adapter.signTransaction(tx, 'badnet' as NetworkName)).rejects.toThrow(
      'Unknown network: badnet',
    );

    vi.stubGlobal('xBullSDK', undefined);
    await expect(adapter.signTransaction(tx, 'testnet')).rejects.toMatchObject({
      code: StellarErrorCode.WALLET_NOT_INSTALLED,
    });
  });

  it('times out a hanging signing request and releases the guard afterwards', async () => {
    vi.useFakeTimers();
    const tx = buildTransaction(Networks.TESTNET);
    const fastAdapter = new XBullAdapter({ signingTimeoutMs: 50 });
    mockSdk.signXDR.mockImplementationOnce(() => new Promise(() => undefined));

    const assertion = expect(fastAdapter.signTransaction(tx, 'testnet')).rejects.toMatchObject({
      code: StellarErrorCode.SIGNING_TIMEOUT,
    });
    await vi.advanceTimersByTimeAsync(50);
    await assertion;

    mockSdk.signXDR.mockResolvedValueOnce('signed_after_timeout');
    await expect(fastAdapter.signTransaction(tx, 'testnet')).resolves.toBe('signed_after_timeout');
  });

  it('rejects concurrent signing requests and recovers after the first settles', async () => {
    const tx = buildTransaction(Networks.TESTNET);
    let resolveSign: (value: string) => void = () => undefined;
    let notifyCalled: () => void = () => undefined;
    const called = new Promise<void>((resolve) => {
      notifyCalled = resolve;
    });
    mockSdk.signXDR.mockImplementationOnce(() => {
      notifyCalled();
      return new Promise((resolve) => {
        resolveSign = resolve;
      });
    });

    const first = adapter.signTransaction(tx, 'testnet');
    await called;
    await expect(adapter.signTransaction(tx, 'testnet')).rejects.toMatchObject({
      code: StellarErrorCode.SIGNING_IN_PROGRESS,
    });

    resolveSign('first_signed');
    await expect(first).resolves.toBe('first_signed');

    mockSdk.signXDR.mockResolvedValueOnce('second_signed');
    await expect(adapter.signTransaction(tx, 'testnet')).resolves.toBe('second_signed');
  });
});
