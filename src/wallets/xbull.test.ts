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
    expect(signer.verify(parsed.hash(), parsed.signatures[0].signature)).toBe(true);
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
});
