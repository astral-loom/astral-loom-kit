import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AlbedoAdapter } from './albedo';
import { StellarErrorCode } from '../errors';
import {
  TransactionBuilder,
  Account,
  Networks,
  Keypair,
  Operation,
  Asset,
  Transaction,
} from '@stellar/stellar-sdk';

function buildTransaction(): Transaction {
  return new TransactionBuilder(new Account(Keypair.random().publicKey(), '1'), {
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

const mockPublicKey = vi.fn();
const mockTx = vi.fn();

vi.mock('@albedo-link/intent', () => ({
  default: {
    publicKey: mockPublicKey,
    tx: mockTx,
  },
}));

describe('AlbedoAdapter', () => {
  let adapter: AlbedoAdapter;

  beforeEach(() => {
    adapter = new AlbedoAdapter();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('connects and returns a public key', async () => {
    mockPublicKey.mockResolvedValueOnce({ pubkey: 'GAAAA' });
    const pubkey = await adapter.connect();
    expect(pubkey).toBe('GAAAA');
    expect(mockPublicKey).toHaveBeenCalledTimes(1);
    expect(await adapter.getPublicKey()).toBe('GAAAA');
  });

  it('returns null for getPublicKey before connect', async () => {
    expect(await adapter.getPublicKey()).toBeNull();
  });

  it('reflects browser availability in isConnected', async () => {
    expect(await adapter.isConnected()).toBe(false);
    vi.stubGlobal('window', {});
    expect(await adapter.isConnected()).toBe(true);
  });

  it('signs a transaction and returns the signed XDR', async () => {
    mockTx.mockResolvedValueOnce({ signed_envelope_xdr: 'mock_signed_xdr' });

    const tx = buildTransaction();

    const signedXdr = await adapter.signTransaction(tx, 'testnet');
    expect(signedXdr).toBe('mock_signed_xdr');
    expect(mockTx).toHaveBeenCalledWith({
      xdr: tx.toXDR(),
      network: 'testnet',
    });
  });

  it('maps mainnet and futurenet to Albedo network identifiers', async () => {
    mockTx.mockResolvedValue({ signed_envelope_xdr: 'signed' });
    const tx = buildTransaction();

    await adapter.signTransaction(tx, 'mainnet');
    expect(mockTx).toHaveBeenLastCalledWith({ xdr: tx.toXDR(), network: 'public' });

    await adapter.signTransaction(tx, 'futurenet');
    expect(mockTx).toHaveBeenLastCalledWith({
      xdr: tx.toXDR(),
      network: Networks.FUTURENET,
    });
  });

  it('maps connection rejections to StellarKitError', async () => {
    mockPublicKey.mockRejectedValueOnce(new Error('User rejected the request'));

    await expect(adapter.connect()).rejects.toMatchObject({
      code: StellarErrorCode.USER_REJECTED,
    });
  });

  it('times out a hanging signing request and releases the guard afterwards', async () => {
    vi.useFakeTimers();
    const tx = buildTransaction();
    const fastAdapter = new AlbedoAdapter({ signingTimeoutMs: 50 });
    mockTx.mockImplementationOnce(() => new Promise(() => undefined));

    const assertion = expect(fastAdapter.signTransaction(tx, 'testnet')).rejects.toMatchObject({
      code: StellarErrorCode.SIGNING_TIMEOUT,
    });
    await vi.advanceTimersByTimeAsync(50);
    await assertion;

    mockTx.mockResolvedValueOnce({ signed_envelope_xdr: 'signed_after_timeout' });
    await expect(fastAdapter.signTransaction(tx, 'testnet')).resolves.toBe('signed_after_timeout');
  });

  it('rejects concurrent signing requests and recovers after the first settles', async () => {
    const tx = buildTransaction();
    let resolveSign: (value: { signed_envelope_xdr: string }) => void = () => undefined;
    let notifyCalled: () => void = () => undefined;
    const called = new Promise<void>((resolve) => {
      notifyCalled = resolve;
    });
    mockTx.mockImplementationOnce(() => {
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

    resolveSign({ signed_envelope_xdr: 'first_signed' });
    await expect(first).resolves.toBe('first_signed');

    mockTx.mockResolvedValueOnce({ signed_envelope_xdr: 'second_signed' });
    await expect(adapter.signTransaction(tx, 'testnet')).resolves.toBe('second_signed');
  });
});
