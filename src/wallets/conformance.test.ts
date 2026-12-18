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
import { FreighterAdapter, type WalletAdapter } from './adapters';
import { AlbedoAdapter } from './albedo';
import { XBullAdapter } from './xbull';
import { StellarErrorCode, StellarKitError } from '../errors';
import type { NetworkName } from '../network';

vi.mock('@stellar/freighter-api', () => ({
  default: {
    isConnected: async () => ({ isConnected: false, error: 'Freighter is not available.' }),
    isAllowed: async () => ({ isAllowed: false }),
    requestAccess: async () => ({ address: '', error: 'Freighter is not available.' }),
    getAddress: async () => ({ address: '', error: 'Freighter is not available.' }),
    signTransaction: async () => ({ signedTxXdr: '', error: 'Freighter is not available.' }),
  },
}));

vi.mock('@albedo-link/intent', () => ({
  default: {
    publicKey: async () => {
      throw { message: 'Action request was rejected by the user.', code: -4 };
    },
    tx: async () => ({ signed_envelope_xdr: '' }),
  },
}));

function buildTransaction(): Transaction {
  const source = Keypair.random();
  return new TransactionBuilder(new Account(source.publicKey(), '1'), {
    fee: '100',
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      Operation.payment({
        destination: Keypair.random().publicKey(),
        asset: Asset.native(),
        amount: '1',
      }),
    )
    .setTimeout(180)
    .build();
}

/**
 * Runs the shared behavioral conformance suite against a WalletAdapter implementation.
 *
 * Example for a third-party adapter:
 *
 * ```ts
 * import { runWalletAdapterConformanceSuite } from 'astral-loom-kit/src/wallets/conformance.test';
 * runWalletAdapterConformanceSuite('MyWalletAdapter', () => new MyWalletAdapter());
 * ```
 *
 * Every failure path must reject with `StellarKitError`, never a raw `Error`.
 */
export function runWalletAdapterConformanceSuite(
  name: string,
  factory: () => WalletAdapter | Promise<WalletAdapter>,
): void {
  describe(`WalletAdapter conformance: ${name}`, () => {
    it('isConnected() resolves to a boolean and never throws', async () => {
      const adapter = await factory();
      const connected = await adapter.isConnected();
      expect(typeof connected).toBe('boolean');
    });

    it('getPublicKey() resolves to string | null and never throws', async () => {
      const adapter = await factory();
      const publicKey = await adapter.getPublicKey();
      expect(publicKey === null || typeof publicKey === 'string').toBe(true);
    });

    it('connect() resolves to a string or rejects with StellarKitError', async () => {
      const adapter = await factory();
      try {
        const publicKey = await adapter.connect();
        expect(typeof publicKey).toBe('string');
      } catch (error) {
        expect(error).toBeInstanceOf(StellarKitError);
      }
    });

    it('signTransaction() rejects invalid networks with StellarKitError', async () => {
      const adapter = await factory();
      const tx = buildTransaction();
      await expect(
        adapter.signTransaction(tx, 'invalid-network' as NetworkName),
      ).rejects.toBeInstanceOf(StellarKitError);
    });

    it('signTransaction() never rejects with a raw unmapped Error', async () => {
      const adapter = await factory();
      const tx = buildTransaction();
      try {
        const signed = await adapter.signTransaction(tx, 'testnet');
        expect(typeof signed).toBe('string');
      } catch (error) {
        expect(error).toBeInstanceOf(StellarKitError);
      }
    });

    it('disconnect() never throws', async () => {
      const adapter = await factory();
      await expect(Promise.resolve(adapter.disconnect?.())).resolves.toBeUndefined();
    });
  });
}

beforeEach(() => {
  delete (globalThis as { xBullSDK?: unknown }).xBullSDK;
});

runWalletAdapterConformanceSuite('FreighterAdapter', () => new FreighterAdapter());
runWalletAdapterConformanceSuite('AlbedoAdapter', () => new AlbedoAdapter());
runWalletAdapterConformanceSuite('XBullAdapter', () => new XBullAdapter());

describe('built-in adapter refusal mapping', () => {
  it('maps unavailable or refused connections to StellarKitError', async () => {
    await expect(new FreighterAdapter().connect()).rejects.toBeInstanceOf(StellarKitError);
    await expect(new AlbedoAdapter().connect()).rejects.toMatchObject({
      code: StellarErrorCode.USER_REJECTED,
    });
    await expect(new XBullAdapter().connect()).rejects.toMatchObject({
      code: StellarErrorCode.WALLET_NOT_INSTALLED,
    });
  });
});
