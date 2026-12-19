import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
  type Transaction,
} from '@stellar/stellar-sdk';
import { MockWalletAdapter } from './mock-wallet-adapter';
import { StellarErrorCode, StellarKitError, buildAndSignTransaction, buildPayment } from '../index';
import type { WalletAdapter } from '../wallets';
import type { NetworkName } from '../network';

function buildTransaction(passphrase: string = Networks.TESTNET): Transaction {
  return new TransactionBuilder(new Account(Keypair.random().publicKey(), '42'), {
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

/**
 * Shared WalletAdapter contract assertions. Every adapter (including
 * MockWalletAdapter) must satisfy this suite before it can be used reliably in
 * downstream tests.
 */
function getFirstSignature(transaction: {
  signatures: readonly { signature: Parameters<Keypair['verify']>[1] }[];
}) {
  const signature = transaction.signatures[0];
  if (!signature) throw new Error('Expected the transaction to contain a signature.');
  return signature.signature;
}

async function expectWalletAdapterConformance(adapter: WalletAdapter): Promise<void> {
  await expect(adapter.isConnected()).resolves.toBe(true);
  const publicKey = await adapter.getPublicKey();
  expect(publicKey).toMatch(/^G[A-Z2-7]{55}$/);
  await expect(adapter.connect()).resolves.toBe(publicKey);

  const tx = buildTransaction();
  const signedXdr = await adapter.signTransaction(tx, 'testnet');
  const signed = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
  expect(signed.toXDR()).not.toBe(tx.toXDR());
  expect(signed.signatures).toHaveLength(1);
  expect(
    Keypair.fromPublicKey(publicKey as string).verify(
      signed.hash(),
      getFirstSignature(signed),
    ),
  ).toBe(true);

  if (adapter.disconnect) {
    await adapter.disconnect();
    await expect(adapter.isConnected()).resolves.toBe(false);
    await expect(adapter.getPublicKey()).resolves.toBeNull();
    await expect(adapter.connect()).resolves.toBe(publicKey);
  }
}

describe('MockWalletAdapter', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  describe('WalletAdapter conformance', () => {
    it('satisfies the full WalletAdapter contract', async () => {
      await expectWalletAdapterConformance(new MockWalletAdapter());
    });

    it('works as a drop-in adapter for buildAndSignTransaction', async () => {
      const wallet = new MockWalletAdapter();
      const source = wallet.publicKey;

      const result = await buildAndSignTransaction({
        network: 'testnet',
        adapter: wallet,
        build: () =>
          buildPayment({
            source,
            sourceSequence: '7',
            destination: Keypair.random().publicKey(),
            assetCode: 'XLM',
            amount: '5',
            network: 'testnet',
          }),
      });

      const signed = TransactionBuilder.fromXDR(result.signedXdr, Networks.TESTNET);
      expect(signed.signatures).toHaveLength(1);
      expect(wallet.keypair.verify(signed.hash(), getFirstSignature(signed))).toBe(true);
      expect(wallet.callCount('signTransaction')).toBe(1);
    });
  });

  describe('connection state and signing', () => {
    it('defaults to connected and exposes a generated keypair', async () => {
      const wallet = new MockWalletAdapter();

      expect(wallet.connected).toBe(true);
      expect(wallet.publicKey).toBe(wallet.keypair.publicKey());
      await expect(wallet.getPublicKey()).resolves.toBe(wallet.publicKey);
      await expect(wallet.isConnected()).resolves.toBe(true);
    });

    it('can start disconnected and connect or disconnect explicitly', async () => {
      const wallet = new MockWalletAdapter({ connected: false });

      expect(wallet.connected).toBe(false);
      await expect(wallet.getPublicKey()).resolves.toBeNull();
      await expect(wallet.isConnected()).resolves.toBe(false);
      await expect(wallet.signTransaction(buildTransaction(), 'testnet')).rejects.toMatchObject({
        code: StellarErrorCode.UNKNOWN_ERROR,
      });

      await expect(wallet.connect()).resolves.toBe(wallet.publicKey);
      expect(wallet.connected).toBe(true);

      await wallet.disconnect();
      expect(wallet.connected).toBe(false);
      await expect(wallet.isConnected()).resolves.toBe(false);
      await expect(wallet.getPublicKey()).resolves.toBeNull();

      wallet.setConnected(true);
      await expect(wallet.isConnected()).resolves.toBe(true);
    });

    it('signs with a custom Keypair and produces real verifiable signatures on every network', async () => {
      const keypair = Keypair.random();
      const wallet = new MockWalletAdapter({ keypair });
      const cases: Array<[NetworkName, string]> = [
        ['testnet', Networks.TESTNET],
        ['mainnet', Networks.PUBLIC],
        ['futurenet', Networks.FUTURENET],
      ];

      for (const [network, passphrase] of cases) {
        const tx = buildTransaction(passphrase);
        const signedXdr = await wallet.signTransaction(tx, network);
        const signed = TransactionBuilder.fromXDR(signedXdr, passphrase);
        expect(signed.signatures).toHaveLength(1);
        expect(keypair.verify(signed.hash(), signed.signatures[0]?.signature)).toBe(true);
      }
    });

    it('rejects with a mapped StellarKitError for an unknown network', async () => {
      const wallet = new MockWalletAdapter();
      const tx = buildTransaction();

      await expect(wallet.signTransaction(tx, 'stellarium' as NetworkName)).rejects.toSatisfy(
        (error: unknown) =>
          error instanceof StellarKitError &&
          error.code === StellarErrorCode.UNKNOWN_ERROR &&
          error.message === 'Unknown network: stellarium',
      );
      expect(wallet.calls[0]?.rejected).toBe(false);
    });

    it('only supports standard transaction envelopes', async () => {
      const wallet = new MockWalletAdapter();
      const tx = buildTransaction();
      const feeBump = TransactionBuilder.buildFeeBumpTransaction(
        wallet.keypair,
        '200',
        tx,
        Networks.TESTNET,
      );

      await expect(
        wallet.signTransaction(feeBump as unknown as Transaction, 'testnet'),
      ).rejects.toMatchObject({
        code: StellarErrorCode.UNKNOWN_ERROR,
      });
    });
  });

  describe('rejections and StellarKitError mapping', () => {
    it('maps user rejection errors to USER_REJECTED', async () => {
      const wallet = new MockWalletAdapter();
      const tx = buildTransaction();
      wallet.rejectNext('signTransaction', new Error('User rejected the request'));

      await expect(wallet.signTransaction(tx, 'testnet')).rejects.toMatchObject({
        code: StellarErrorCode.USER_REJECTED,
        message: 'User rejected the request',
      });
      expect(wallet.calls[0]?.rejected).toBe(true);

      // One-shot rejection is consumed; the next signing call succeeds.
      await expect(wallet.signTransaction(tx, 'testnet')).resolves.toEqual(expect.any(String));
      expect(wallet.calls[1]?.rejected).toBe(false);
    });

    it('supports constructor rejection configuration with method targeting and mapping', async () => {
      const wallet = new MockWalletAdapter({
        rejection: {
          methods: 'connect',
          message: 'Wallet is not installed or not available.',
        },
      });
      const tx = buildTransaction();

      await expect(wallet.connect()).rejects.toMatchObject({
        code: StellarErrorCode.WALLET_NOT_INSTALLED,
        message: 'Wallet is not installed or not available.',
      });
      expect(wallet.connected).toBe(true);

      await expect(wallet.signTransaction(tx, 'testnet')).resolves.toEqual(expect.any(String));
      expect(wallet.getCalls('connect')[0]?.rejected).toBe(true);
      expect(wallet.getCalls('signTransaction')[0]?.rejected).toBe(false);
    });

    it('maps Horizon result-code errors passed as rejection.error', async () => {
      const wallet = new MockWalletAdapter({
        rejection: {
          methods: ['signTransaction'],
          error: {
            response: {
              data: {
                extras: {
                  result_codes: { operations: ['op_underfunded'] },
                },
              },
            },
          },
        },
      });

      await expect(wallet.signTransaction(buildTransaction(), 'testnet')).rejects.toMatchObject({
        code: StellarErrorCode.INSUFFICIENT_BALANCE,
        message: 'Insufficient balance to complete this operation.',
      });
    });

    it('supports default, all-method, one-time, and finite rejection rules', async () => {
      const defaultWallet = new MockWalletAdapter({
        rejection: new Error('User declined to sign'),
      });
      await expect(
        defaultWallet.signTransaction(buildTransaction(), 'testnet'),
      ).rejects.toMatchObject({ code: StellarErrorCode.USER_REJECTED });

      const allWallet = new MockWalletAdapter();
      allWallet.rejectAll('all', 'Wallet not available');
      await expect(allWallet.connect()).rejects.toMatchObject({
        code: StellarErrorCode.WALLET_NOT_INSTALLED,
      });
      await expect(allWallet.isConnected()).rejects.toMatchObject({
        code: StellarErrorCode.WALLET_NOT_INSTALLED,
      });
      allWallet.clearRejections();
      await expect(allWallet.isConnected()).resolves.toBe(true);

      const finiteWallet = new MockWalletAdapter({
        rejection: {
          methods: 'isConnected',
          error: new Error('User rejected'),
          times: 2,
        },
      });
      await expect(finiteWallet.isConnected()).rejects.toMatchObject({
        code: StellarErrorCode.USER_REJECTED,
      });
      await expect(finiteWallet.isConnected()).rejects.toMatchObject({
        code: StellarErrorCode.USER_REJECTED,
      });
      await expect(finiteWallet.isConnected()).resolves.toBe(true);

      const ignoredWallet = new MockWalletAdapter({
        rejection: { methods: 'signTransaction', times: 0 },
      });
      await expect(ignoredWallet.signTransaction(buildTransaction(), 'testnet')).resolves.toEqual(
        expect.any(String),
      );
    });

    it('supports message and string rejection shorthands and preserves StellarKitError instances', async () => {
      const messageWallet = new MockWalletAdapter({
        rejection: { methods: 'signTransaction', message: 'User denied access' },
      });
      await expect(
        messageWallet.signTransaction(buildTransaction(), 'testnet'),
      ).rejects.toMatchObject({
        code: StellarErrorCode.USER_REJECTED,
        message: 'User denied access',
      });

      const shorthandWallet = new MockWalletAdapter({ rejection: 'User declined to sign' });
      await expect(
        shorthandWallet.signTransaction(buildTransaction(), 'testnet'),
      ).rejects.toMatchObject({
        code: StellarErrorCode.USER_REJECTED,
        message: 'User declined to sign',
      });

      const original = new StellarKitError(StellarErrorCode.BAD_AUTH, 'Custom bad auth');
      const originalWallet = new MockWalletAdapter();
      originalWallet.rejectAll('signTransaction', original);
      await expect(originalWallet.signTransaction(buildTransaction(), 'testnet')).rejects.toBe(
        original,
      );
    });

    it('validates rejection and latency configuration', () => {
      expect(
        () =>
          new MockWalletAdapter({
            rejection: { methods: 'signTransaction', times: Number.NaN },
          }),
      ).toThrow(/rejection\.times/);
      expect(
        () =>
          new MockWalletAdapter({
            rejection: { methods: 'signTransaction', times: -1 },
          }),
      ).toThrow(/rejection\.times/);
      expect(() => new MockWalletAdapter({ latencyMs: -5 })).toThrow(/latencyMs/);
      expect(() => new MockWalletAdapter({ latencyMs: Number.POSITIVE_INFINITY })).toThrow(
        /latencyMs/,
      );
      expect(() => new MockWalletAdapter({ latencyMs: { connect: -1 } })).toThrow(/latencyMs/);
    });
  });

  describe('latency simulation', () => {
    it('delays calls using a numeric latency without blocking the call record', async () => {
      vi.useFakeTimers();
      const wallet = new MockWalletAdapter({ latencyMs: 40 });
      const tx = buildTransaction();

      let settled = false;
      const signing = wallet.signTransaction(tx, 'testnet').then((xdr) => {
        settled = true;
        return xdr;
      });
      expect(wallet.wasCalled('signTransaction')).toBe(true);
      await vi.advanceTimersByTimeAsync(39);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await expect(signing).resolves.toEqual(expect.any(String));
      expect(settled).toBe(true);
    });

    it('supports per-method latency and setLatency updates', async () => {
      vi.useFakeTimers();
      const wallet = new MockWalletAdapter({ latencyMs: { isConnected: 25, connect: 10 } });

      const connected = wallet.isConnected();
      const connect = wallet.connect();
      await vi.advanceTimersByTimeAsync(10);
      await expect(connect).resolves.toBe(wallet.publicKey);
      await vi.advanceTimersByTimeAsync(15);
      await expect(connected).resolves.toBe(true);

      wallet.setLatency({ signTransaction: 5 });
      const tx = buildTransaction();
      const signed = wallet.signTransaction(tx, 'testnet');
      await vi.advanceTimersByTimeAsync(5);
      await expect(signed).resolves.toEqual(expect.any(String));
    });
  });

  describe('call history assertions', () => {
    it('records every method call with arguments and rejection status', async () => {
      const wallet = new MockWalletAdapter();
      const tx = buildTransaction();
      await wallet.isConnected();
      await wallet.connect();
      await wallet.signTransaction(tx, 'testnet');
      await wallet.getPublicKey();
      await wallet.disconnect();

      expect(wallet.calls.map((call) => call.method)).toEqual([
        'isConnected',
        'connect',
        'signTransaction',
        'getPublicKey',
        'disconnect',
      ]);
      expect(wallet.history).toEqual(wallet.calls);
      expect(wallet.getCalls('signTransaction')).toHaveLength(1);
      expect(wallet.getCalls('signTransaction')[0]?.args).toEqual([tx, 'testnet']);
      expect(wallet.callCount()).toBe(5);
      expect(wallet.callCount('signTransaction')).toBe(1);
      expect(wallet.wasCalled('disconnect')).toBe(true);
      expect(wallet.wasCalled('connect')).toBe(true);
      expect(wallet.wasCalled('getPublicKey')).toBe(true);

      // Returned arrays are snapshots, not mutable internal state.
      wallet.calls.pop();
      expect(wallet.callCount()).toBe(5);
    });

    it('resets calls and rules independently or together', async () => {
      const wallet = new MockWalletAdapter();
      await wallet.isConnected();
      wallet.rejectNext('isConnected', new Error('User rejected'));
      expect(wallet.getCalls()).toHaveLength(1);

      wallet.resetCalls();
      expect(wallet.callCount()).toBe(0);
      await expect(wallet.isConnected()).rejects.toMatchObject({
        code: StellarErrorCode.USER_REJECTED,
      });

      wallet.rejectNext('isConnected', new Error('User rejected'));
      wallet.reset();
      expect(wallet.callCount()).toBe(0);
      await expect(wallet.isConnected()).resolves.toBe(true);
    });
  });
});
