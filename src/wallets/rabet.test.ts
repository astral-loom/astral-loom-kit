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
import { RabetAdapter } from './rabet';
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

describe('RabetAdapter', () => {
  let adapter: RabetAdapter;
  let provider: {
    connect: ReturnType<typeof vi.fn>;
    sign: ReturnType<typeof vi.fn>;
    close: ReturnType<typeof vi.fn>;
    isUnlocked: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    adapter = new RabetAdapter();
    provider = {
      connect: vi.fn(),
      sign: vi.fn(),
      close: vi.fn(),
      isUnlocked: vi.fn(),
    };
    vi.stubGlobal('window', { rabet: provider });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('reports connection state from the extension lock state', async () => {
    provider.isUnlocked.mockResolvedValueOnce(true);
    await expect(adapter.isConnected()).resolves.toBe(true);

    provider.isUnlocked.mockResolvedValueOnce(false);
    await expect(adapter.isConnected()).resolves.toBe(false);

    vi.stubGlobal('window', undefined);
    await expect(adapter.isConnected()).resolves.toBe(false);
  });

  it('connects and returns the public key from object or string results', async () => {
    const publicKey = Keypair.random().publicKey();
    provider.connect.mockResolvedValueOnce({ publicKey });

    await expect(adapter.connect()).resolves.toBe(publicKey);
    await expect(adapter.getPublicKey()).resolves.toBe(publicKey);

    const secondKey = Keypair.random().publicKey();
    provider.connect.mockResolvedValueOnce(secondKey);
    await expect(adapter.connect()).resolves.toBe(secondKey);
  });

  it('rejects with WALLET_NOT_INSTALLED when the extension is missing', async () => {
    vi.stubGlobal('window', undefined);

    await expect(adapter.connect()).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof StellarKitError && error.code === StellarErrorCode.WALLET_NOT_INSTALLED,
    );
    await expect(adapter.isConnected()).resolves.toBe(false);
  });

  it('maps user cancellations to USER_REJECTED', async () => {
    provider.connect.mockRejectedValueOnce(new Error('User cancelled the request'));

    await expect(adapter.connect()).rejects.toMatchObject({
      code: StellarErrorCode.USER_REJECTED,
    });
  });

  it.each([
    ['testnet', Networks.TESTNET],
    ['mainnet', Networks.PUBLIC],
  ] as const)(
    'signs transactions with the %s network label and returns a valid signature',
    async (network, passphrase) => {
      const signer = Keypair.random();
      const tx = buildTransaction(passphrase);
      provider.sign.mockImplementationOnce(async (xdr: string, rabetNetwork: string) => {
        const parsed = TransactionBuilder.fromXDR(
          xdr,
          rabetNetwork === 'mainnet' ? Networks.PUBLIC : Networks.TESTNET,
        );
        parsed.sign(signer);
        return { xdr: parsed.toXDR() };
      });

      const signedXdr = await adapter.signTransaction(tx, network);
      expect(provider.sign).toHaveBeenCalledWith(tx.toXDR(), network);

      const signed = TransactionBuilder.fromXDR(signedXdr, passphrase);
      expect(signed.signatures).toHaveLength(1);
      expect(signer.verify(signed.hash(), getTestItem(signed.signatures, 0).signature)).toBe(true);
    },
  );

  it('rejects unsupported networks and missing extensions during signing', async () => {
    const tx = buildTransaction(Networks.TESTNET);

    await expect(adapter.signTransaction(tx, 'futurenet')).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof StellarKitError &&
        error.code === StellarErrorCode.VALIDATION_ERROR &&
        error.message.includes('futurenet'),
    );
    expect(provider.sign).not.toHaveBeenCalled();

    vi.stubGlobal('window', undefined);
    await expect(adapter.signTransaction(tx, 'testnet')).rejects.toMatchObject({
      code: StellarErrorCode.WALLET_NOT_INSTALLED,
    });
  });

  it('maps signing cancellation to USER_REJECTED', async () => {
    const tx = buildTransaction(Networks.TESTNET);
    provider.sign.mockRejectedValueOnce(new Error('User rejected the request'));

    await expect(adapter.signTransaction(tx, 'testnet')).rejects.toMatchObject({
      code: StellarErrorCode.USER_REJECTED,
    });
  });

  it('closes the provider and clears session state on disconnect', async () => {
    const publicKey = Keypair.random().publicKey();
    provider.connect.mockResolvedValueOnce({ publicKey });
    await adapter.connect();

    await adapter.disconnect();

    expect(provider.close).toHaveBeenCalledTimes(1);
    await expect(adapter.getPublicKey()).resolves.toBeNull();
  });
});
