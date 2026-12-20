import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';
import { LobstrAdapter } from './lobstr';

describe('LobstrAdapter', () => {
  let adapter: LobstrAdapter;
  let api: {
    isConnected: ReturnType<typeof vi.fn>;
    getPublicKey: ReturnType<typeof vi.fn>;
    signTransaction: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    adapter = new LobstrAdapter();
    api = {
      isConnected: vi.fn(),
      getPublicKey: vi.fn(),
      signTransaction: vi.fn(),
    };
    (globalThis as unknown as { __lobstrSignerExtensionApi?: unknown }).__lobstrSignerExtensionApi =
      api;
  });

  afterEach(() => {
    delete (globalThis as unknown as { __lobstrSignerExtensionApi?: unknown })
      .__lobstrSignerExtensionApi;
    vi.useRealTimers();
  });

  function buildTransaction(passphrase: string) {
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

  it('connects and caches the session public key', async () => {
    const pubkey = Keypair.random().publicKey();
    api.getPublicKey.mockResolvedValueOnce(pubkey).mockResolvedValueOnce(pubkey);

    await expect(adapter.connect()).resolves.toBe(pubkey);
    await expect(adapter.getPublicKey()).resolves.toBe(pubkey);
  });

  it('reports connected state from the extension API and falls back safely', async () => {
    api.isConnected.mockResolvedValueOnce(true);
    await expect(adapter.isConnected()).resolves.toBe(true);

    api.isConnected.mockRejectedValueOnce(new Error('boom'));
    await expect(adapter.isConnected()).resolves.toBe(false);
  });

  it('signs a transaction XDR envelope using the configured network passphrase', async () => {
    const signer = Keypair.random();
    const tx = buildTransaction(Networks.TESTNET);
    api.signTransaction.mockImplementationOnce(
      async (xdr: string, options?: { networkPassphrase?: string }) => {
        const parsed = TransactionBuilder.fromXDR(
          xdr,
          options?.networkPassphrase ?? Networks.TESTNET,
        );
        parsed.sign(signer);
        return parsed.toXDR();
      },
    );

    const signedXdr = await adapter.signTransaction(tx, 'testnet');
    expect(api.signTransaction).toHaveBeenCalledWith(tx.toXDR(), {
      networkPassphrase: Networks.TESTNET,
      network: 'testnet',
    });

    const signed = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
    expect(signed.signatures).toHaveLength(1);
    expect(signer.verify(signed.hash(), signed.signatures[0]!.signature)).toBe(true);
  });

  it('maps user rejection to USER_REJECTED', async () => {
    api.getPublicKey.mockRejectedValueOnce(new Error('User rejected the request'));
    await expect(adapter.connect()).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof StellarKitError && error.code === StellarErrorCode.USER_REJECTED,
    );
  });

  it('maps missing extension/module failures to WALLET_NOT_INSTALLED', async () => {
    delete (globalThis as unknown as { __lobstrSignerExtensionApi?: unknown })
      .__lobstrSignerExtensionApi;
    // no injected API and package not installed in test env -> lazy import fails and maps
    const missingAdapter = new LobstrAdapter();
    await expect(missingAdapter.connect()).rejects.toSatisfy(
      (error: unknown) =>
        error instanceof StellarKitError && error.code === StellarErrorCode.WALLET_NOT_INSTALLED,
    );
  });

  it('rejects invalid network and missing signed payloads with mapped errors', async () => {
    const tx = buildTransaction(Networks.TESTNET);
    await expect(adapter.signTransaction(tx, 'badnet' as never)).rejects.toMatchObject({
      code: StellarErrorCode.INVALID_INPUT,
    });

    api.signTransaction.mockResolvedValueOnce({ nope: true });
    await expect(adapter.signTransaction(tx, 'testnet')).rejects.toMatchObject({
      code: StellarErrorCode.UNKNOWN_ERROR,
      message: 'LOBSTR did not return a signed transaction.',
    });
  });

  it('disconnect clears cached session state', async () => {
    const pubkey = Keypair.random().publicKey();
    api.getPublicKey.mockResolvedValueOnce(pubkey).mockResolvedValueOnce(null);
    await adapter.connect();
    adapter.disconnect();
    await expect(adapter.getPublicKey()).resolves.toBeNull();
  });
});
