import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  Transaction,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { AlbedoAdapter } from './albedo';
import type { NetworkName } from '../network';
import { StellarErrorCode, StellarKitError } from '../errors';

function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const albedo = vi.hoisted(() => ({
  publicKey: vi.fn(),
  tx: vi.fn(),
  libraryAvailable: true,
}));

vi.mock('@albedo-link/intent', () => ({
  get default() {
    if (!albedo.libraryAvailable) {
      throw new Error('Cannot find module "@albedo-link/intent"');
    }
    return { publicKey: albedo.publicKey, tx: albedo.tx };
  },
}));

const walletSigner = Keypair.random();

function buildTransaction(passphrase: string): Transaction {
  const source = Keypair.random();
  return new TransactionBuilder(new Account(source.publicKey(), '42'), {
    fee: '100',
    networkPassphrase: passphrase,
  })
    .addOperation(
      Operation.payment({
        destination: Keypair.random().publicKey(),
        asset: Asset.native(),
        amount: '25',
      }),
    )
    .setTimeout(180)
    .build();
}

describe('AlbedoAdapter (integration)', () => {
  let adapter: AlbedoAdapter;

  beforeEach(() => {
    vi.resetAllMocks();
    albedo.libraryAvailable = true;
    adapter = new AlbedoAdapter();
  });

  describe('connect(), getPublicKey(), disconnect()', () => {
    it('resolves with the public key, caches it, and clears on disconnect', async () => {
      const pubkey = Keypair.random().publicKey();
      albedo.publicKey.mockResolvedValue({ pubkey });

      await expect(adapter.getPublicKey()).resolves.toBeNull();
      await expect(adapter.connect()).resolves.toBe(pubkey);
      await expect(adapter.getPublicKey()).resolves.toBe(pubkey);

      adapter.disconnect();
      await expect(adapter.getPublicKey()).resolves.toBeNull();
    });

    it('rejects with StellarKitError when the intent library is unavailable', async () => {
      albedo.libraryAvailable = false;

      await expect(adapter.connect()).rejects.toBeInstanceOf(StellarKitError);
    });

    it('maps user prompt rejection to USER_REJECTED', async () => {
      const rejection = { message: 'Action request was rejected by the user.', code: -4 };
      albedo.publicKey.mockRejectedValue(rejection);

      await expect(adapter.connect()).rejects.toMatchObject({
        code: StellarErrorCode.USER_REJECTED,
        message: 'Action request was rejected by the user.',
        originalError: rejection,
      });
    });
  });

  describe('signTransaction()', () => {
    it('returns a valid XDR envelope carrying the wallet signature', async () => {
      albedo.tx.mockImplementation(async ({ xdr }: { xdr: string }) => {
        const parsed = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
        parsed.sign(walletSigner);
        return { signed_envelope_xdr: parsed.toXDR() };
      });
      const tx = buildTransaction(Networks.TESTNET);

      const signedXdr = await adapter.signTransaction(tx, 'testnet');

      expect(albedo.tx).toHaveBeenCalledWith({
        xdr: tx.toXDR(),
        network: 'testnet',
      });

      const signed = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
      expect(signed.signatures).toHaveLength(1);
      expect(walletSigner.verify(signed.hash(), getTestItem(signed.signatures, 0).signature)).toBe(
        true,
      );
    });

    it.each([
      ['testnet', Networks.TESTNET, 'testnet'],
      ['mainnet', Networks.PUBLIC, 'public'],
      ['futurenet', Networks.FUTURENET, Networks.FUTURENET],
    ] as const)(
      'forwards the correct Albedo network identifier for %s',
      async (network, passphrase, expectedAlbedoNetwork) => {
        albedo.tx.mockResolvedValue({ signed_envelope_xdr: 'AAAA' });
        const tx = buildTransaction(passphrase);

        await adapter.signTransaction(tx, network);

        expect(albedo.tx).toHaveBeenCalledWith({
          xdr: tx.toXDR(),
          network: expectedAlbedoNetwork,
        });
      },
    );

    it('rejects with StellarKitError for an unknown network', async () => {
      const tx = buildTransaction(Networks.TESTNET);

      await expect(adapter.signTransaction(tx, 'stellarium' as NetworkName)).rejects.toThrow(
        'Unknown network: stellarium',
      );
    });
  });
});
