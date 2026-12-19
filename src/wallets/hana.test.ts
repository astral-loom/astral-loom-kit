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
import { HanaAdapter } from './hana';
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

describe('HanaAdapter', () => {
  let adapter: HanaAdapter;
  let provider: {
    connect: ReturnType<typeof vi.fn>;
    getPublicKey: ReturnType<typeof vi.fn>;
    signTransaction: ReturnType<typeof vi.fn>;
    isConnected: ReturnType<typeof vi.fn>;
    disconnect: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    adapter = new HanaAdapter();
    provider = {
      connect: vi.fn(),
      getPublicKey: vi.fn(),
      signTransaction: vi.fn(),
      isConnected: vi.fn(),
      disconnect: vi.fn(),
    };
    vi.stubGlobal('window', { hanaWallet: { stellar: provider } });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('handles missing hanaWallet and missing stellar sub-provider safely', async () => {
    vi.stubGlobal('window', {});
    await expect(adapter.isConnected()).resolves.toBe(false);
    await expect(adapter.connect()).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof StellarKitError && error.code === StellarErrorCode.WALLET_NOT_INSTALLED,
    );

    vi.stubGlobal('window', { hanaWallet: {} });
    await expect(adapter.isConnected()).resolves.toBe(false);
    await expect(adapter.connect()).rejects.toMatchObject({
      code: StellarErrorCode.WALLET_NOT_INSTALLED,
    });
  });

  it('connects and supports object and string public key results', async () => {
    const publicKey = Keypair.random().publicKey();
    provider.connect.mockResolvedValueOnce({ publicKey });
    await expect(adapter.connect()).resolves.toBe(publicKey);

    const secondKey = Keypair.random().publicKey();
    provider.connect.mockResolvedValueOnce(secondKey);
    await expect(adapter.connect()).resolves.toBe(secondKey);
  });

  it('fetches the public key silently and caches it', async () => {
    const publicKey = Keypair.random().publicKey();
    provider.getPublicKey.mockResolvedValueOnce({ publicKey });

    await expect(adapter.getPublicKey()).resolves.toBe(publicKey);
    expect(provider.getPublicKey).toHaveBeenCalledTimes(1);
  });

  it('returns null for getPublicKey when the provider is missing', async () => {
    vi.stubGlobal('window', undefined);
    await expect(adapter.getPublicKey()).resolves.toBeNull();
  });

  it.each([
    ['testnet', Networks.TESTNET],
    ['mainnet', Networks.PUBLIC],
  ] as const)('signs transactions with the %s network passphrase', async (network, passphrase) => {
    const signer = Keypair.random();
    const tx = buildTransaction(passphrase);
    provider.signTransaction.mockImplementationOnce(
      async (xdr: string, options?: { networkPassphrase?: string }) => {
        const parsed = TransactionBuilder.fromXDR(
          xdr,
          options?.networkPassphrase ?? Networks.TESTNET,
        );
        parsed.sign(signer);
        return { signedTxXdr: parsed.toXDR() };
      },
    );

    const signedXdr = await adapter.signTransaction(tx, network);
    expect(provider.signTransaction).toHaveBeenCalledWith(tx.toXDR(), {
      networkPassphrase: passphrase,
    });

    const signed = TransactionBuilder.fromXDR(signedXdr, passphrase);
    expect(signed.signatures).toHaveLength(1);
    expect(signer.verify(signed.hash(), getTestItem(signed.signatures, 0).signature)).toBe(true);
  });

  it('accepts string signing results and rejects missing signed XDR', async () => {
    const tx = buildTransaction(Networks.TESTNET);
    provider.signTransaction.mockResolvedValueOnce('signed_xdr');
    await expect(adapter.signTransaction(tx, 'testnet')).resolves.toBe('signed_xdr');

    provider.signTransaction.mockResolvedValueOnce({});
    await expect(adapter.signTransaction(tx, 'testnet')).rejects.toMatchObject({
      code: StellarErrorCode.UNKNOWN_ERROR,
    });
  });

  it('maps wallet rejections, locked states, and missing providers', async () => {
    provider.connect.mockRejectedValueOnce(new Error('User rejected the request'));
    await expect(adapter.connect()).rejects.toMatchObject({
      code: StellarErrorCode.USER_REJECTED,
    });

    provider.connect.mockRejectedValueOnce(new Error('Hana wallet is locked'));
    await expect(adapter.connect()).rejects.toMatchObject({
      code: StellarErrorCode.NOT_AUTHORIZED,
    });

    const tx = buildTransaction(Networks.TESTNET);
    vi.stubGlobal('window', undefined);
    await expect(adapter.signTransaction(tx, 'testnet')).rejects.toMatchObject({
      code: StellarErrorCode.WALLET_NOT_INSTALLED,
    });
  });

  it('checks provider connection state and disconnects cleanly', async () => {
    provider.isConnected.mockResolvedValueOnce(true);
    await expect(adapter.isConnected()).resolves.toBe(true);

    provider.isConnected.mockResolvedValueOnce(false);
    await expect(adapter.isConnected()).resolves.toBe(false);

    const publicKey = Keypair.random().publicKey();
    provider.connect.mockResolvedValueOnce({ publicKey });
    await adapter.connect();

    await adapter.disconnect();
    expect(provider.disconnect).toHaveBeenCalledTimes(1);
    await expect(adapter.getPublicKey()).resolves.toBeNull();
  });
});
