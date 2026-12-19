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
import { FreighterAdapter } from './adapters';
import type { WalletAdapter } from './adapters';
import type { NetworkName } from '../network';
import { StellarErrorCode, StellarKitError } from '../errors';

function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const freighter = vi.hoisted(() => ({
  isConnected: vi.fn(),
  requestAccess: vi.fn(),
  getAddress: vi.fn(),
  getNetwork: vi.fn(),
  signTransaction: vi.fn(),
}));

vi.mock('@stellar/freighter-api', () => ({ ...freighter, default: freighter }));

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

describe('FreighterAdapter (integration)', () => {
  let adapter: WalletAdapter;

  beforeEach(() => {
    vi.resetAllMocks();
    adapter = new FreighterAdapter();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('connect()', () => {
    it('resolves with the address once the user grants access', async () => {
      const address = Keypair.random().publicKey();
      freighter.isConnected.mockResolvedValue({ isConnected: true });
      freighter.requestAccess.mockResolvedValue({ address });

      await expect(adapter.connect()).resolves.toBe(address);
      expect(freighter.requestAccess).toHaveBeenCalledTimes(1);
    });

    it('rejects with WALLET_NOT_INSTALLED when extension is not installed', async () => {
      freighter.isConnected.mockResolvedValue({ isConnected: false });

      await expect(adapter.connect()).rejects.toSatisfy(
        (err: unknown) =>
          err instanceof StellarKitError &&
          err.code === StellarErrorCode.WALLET_NOT_INSTALLED &&
          err.message === 'Freighter is not installed or not available.',
      );
      expect(freighter.requestAccess).not.toHaveBeenCalled();
    });

    it('handles Freighter v6 object errors (FreighterApiError) without [object Object]', async () => {
      freighter.isConnected.mockResolvedValue({ isConnected: true });
      freighter.requestAccess.mockResolvedValue({
        address: '',
        error: { code: -4, message: 'User denied access' },
      });

      await expect(adapter.connect()).rejects.toMatchObject({
        code: StellarErrorCode.USER_REJECTED,
        message: 'User denied access',
      });
    });

    it('treats a throwing extension API as not installed', async () => {
      freighter.isConnected.mockRejectedValue(new Error('Extension context invalidated'));

      await expect(adapter.isConnected()).resolves.toBe(false);
      await expect(adapter.connect()).rejects.toThrow(
        'Freighter is not installed or not available.',
      );
    });

    it('maps string errors and missing error messages from the extension', async () => {
      freighter.isConnected.mockResolvedValue({ isConnected: true });
      freighter.requestAccess.mockResolvedValueOnce({
        address: '',
        error: 'User denied access',
      });
      await expect(adapter.connect()).rejects.toMatchObject({
        code: StellarErrorCode.USER_REJECTED,
        message: 'User denied access',
      });

      freighter.requestAccess.mockResolvedValueOnce({
        address: '',
        error: { code: -1 },
      });
      await expect(adapter.connect()).rejects.toMatchObject({
        code: StellarErrorCode.UNKNOWN_ERROR,
        message: 'Freighter wallet request failed.',
      });
    });

    it('rejects with a clear error when the extension returns no address', async () => {
      freighter.isConnected.mockResolvedValue({ isConnected: true });
      freighter.requestAccess.mockResolvedValue({ address: '' });

      await expect(adapter.connect()).rejects.toMatchObject({
        code: StellarErrorCode.UNKNOWN_ERROR,
        message: 'Freighter did not return a public key.',
      });
    });
  });

  describe('signTransaction()', () => {
    it('returns a valid XDR envelope carrying the wallet signature', async () => {
      freighter.signTransaction.mockImplementation(
        async (xdr: string, opts?: { networkPassphrase?: string }) => {
          const parsed = TransactionBuilder.fromXDR(
            xdr,
            opts?.networkPassphrase ?? Networks.TESTNET,
          );
          parsed.sign(walletSigner);
          return { signedTxXdr: parsed.toXDR(), signerAddress: walletSigner.publicKey() };
        },
      );
      const tx = buildTransaction(Networks.TESTNET);

      const signedXdr = await adapter.signTransaction(tx, 'testnet');

      expect(freighter.signTransaction).toHaveBeenCalledWith(tx.toXDR(), {
        networkPassphrase: Networks.TESTNET,
      });

      const signed = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
      expect(signed.signatures).toHaveLength(1);
      expect(walletSigner.verify(signed.hash(), getTestItem(signed.signatures, 0).signature)).toBe(
        true,
      );
    });

    it.each([
      ['testnet', Networks.TESTNET],
      ['mainnet', Networks.PUBLIC],
      ['futurenet', Networks.FUTURENET],
    ] as const)(
      'forwards the official %s network passphrase to the extension',
      async (network, passphrase) => {
        freighter.signTransaction.mockResolvedValue({ signedTxXdr: 'AAAA', signerAddress: 'G...' });
        const tx = buildTransaction(passphrase);

        await adapter.signTransaction(tx, network);

        expect(freighter.signTransaction).toHaveBeenCalledWith(tx.toXDR(), {
          networkPassphrase: passphrase,
        });
      },
    );

    it('rejects with USER_REJECTED when the user declines to sign (v6 object error)', async () => {
      freighter.signTransaction.mockResolvedValue({
        signedTxXdr: '',
        error: { code: -4, message: 'User declined to sign the transaction' },
      });
      const tx = buildTransaction(Networks.TESTNET);

      await expect(adapter.signTransaction(tx, 'testnet')).rejects.toMatchObject({
        code: StellarErrorCode.USER_REJECTED,
        message: 'User declined to sign the transaction',
      });
    });

    it('maps string errors returned while signing', async () => {
      freighter.signTransaction.mockResolvedValue({
        signedTxXdr: '',
        error: 'User denied signing',
      });
      const tx = buildTransaction(Networks.TESTNET);

      await expect(adapter.signTransaction(tx, 'testnet')).rejects.toMatchObject({
        code: StellarErrorCode.USER_REJECTED,
        message: 'User denied signing',
      });
    });

    it('rejects with a StellarKitError for an unknown network', async () => {
      const tx = buildTransaction(Networks.TESTNET);

      await expect(adapter.signTransaction(tx, 'stellarium' as NetworkName)).rejects.toThrow(
        'Unknown network: stellarium',
      );
      expect(freighter.signTransaction).not.toHaveBeenCalled();
    });
  });

  describe('signing timeout and concurrency guards', () => {
    it('times out a hanging signing request and releases the guard afterwards', async () => {
      vi.useFakeTimers();
      const tx = buildTransaction(Networks.TESTNET);
      const fastAdapter = new FreighterAdapter({ signingTimeoutMs: 50 });
      freighter.signTransaction.mockImplementationOnce(() => new Promise(() => undefined));

      const assertion = expect(fastAdapter.signTransaction(tx, 'testnet')).rejects.toMatchObject({
        code: StellarErrorCode.SIGNING_TIMEOUT,
      });
      await vi.advanceTimersByTimeAsync(50);
      await assertion;

      freighter.signTransaction.mockResolvedValueOnce({ signedTxXdr: 'signed_after_timeout' });
      await expect(fastAdapter.signTransaction(tx, 'testnet')).resolves.toBe(
        'signed_after_timeout',
      );
    });

    it('rejects concurrent signing requests and recovers after the first settles', async () => {
      const tx = buildTransaction(Networks.TESTNET);
      let resolveSign: (value: { signedTxXdr: string }) => void = () => undefined;
      let notifyCalled: () => void = () => undefined;
      const called = new Promise<void>((resolve) => {
        notifyCalled = resolve;
      });
      freighter.signTransaction.mockImplementationOnce(() => {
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

      resolveSign({ signedTxXdr: 'first_signed' });
      await expect(first).resolves.toBe('first_signed');

      freighter.signTransaction.mockResolvedValueOnce({ signedTxXdr: 'second_signed' });
      await expect(adapter.signTransaction(tx, 'testnet')).resolves.toBe('second_signed');
    });
  });

  describe('network state', () => {
    it('getNetwork() returns the passphrase or network name reported by the extension', async () => {
      freighter.getNetwork.mockResolvedValue({
        network: 'TESTNET',
        networkPassphrase: Networks.TESTNET,
      });
      await expect(adapter.getNetwork?.()).resolves.toBe(Networks.TESTNET);

      freighter.getNetwork.mockResolvedValue({ network: 'FUTURENET' });
      await expect(adapter.getNetwork?.()).resolves.toBe('FUTURENET');

      freighter.getNetwork.mockResolvedValue({});
      await expect(adapter.getNetwork?.()).resolves.toBeNull();
    });

    it('getNetwork() maps extension errors to StellarKitError', async () => {
      freighter.getNetwork.mockResolvedValue({
        error: { code: -4, message: 'User denied network access' },
      });
      await expect(adapter.getNetwork?.()).rejects.toMatchObject({
        code: StellarErrorCode.USER_REJECTED,
      });
    });
  });

  describe('connection state', () => {
    it('getPublicKey() returns the address when connected and null when empty or locked', async () => {
      const address = Keypair.random().publicKey();
      freighter.isConnected.mockResolvedValue({ isConnected: true });
      freighter.getAddress.mockResolvedValue({ address });
      await expect(adapter.getPublicKey()).resolves.toBe(address);

      freighter.getAddress.mockResolvedValue({ address: '' });
      await expect(adapter.getPublicKey()).resolves.toBeNull();

      freighter.getAddress.mockResolvedValue({ address: '', error: 'Locked' });
      await expect(adapter.getPublicKey()).resolves.toBeNull();

      freighter.isConnected.mockResolvedValue({ isConnected: false });
      await expect(adapter.getPublicKey()).resolves.toBeNull();
    });

    it('getPublicKey() returns null when the extension call throws', async () => {
      freighter.isConnected.mockResolvedValue({ isConnected: true });
      freighter.getAddress.mockRejectedValue(new Error('Extension disconnected'));

      await expect(adapter.getPublicKey()).resolves.toBeNull();
    });

    it('isConnected() reflects extension state and handles object errors', async () => {
      freighter.isConnected.mockResolvedValue({ isConnected: true });
      await expect(adapter.isConnected()).resolves.toBe(true);

      freighter.isConnected.mockResolvedValue({ isConnected: false });
      await expect(adapter.isConnected()).resolves.toBe(false);

      freighter.isConnected.mockResolvedValue({ error: { code: -1, message: 'Locked' } });
      await expect(adapter.isConnected()).resolves.toBe(false);
    });
  });
});
