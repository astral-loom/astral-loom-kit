import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AlbedoAdapter } from './albedo';
import {
  TransactionBuilder,
  Account,
  Networks,
  Keypair,
  Operation,
  Asset,
} from '@stellar/stellar-sdk';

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

    const tx = new TransactionBuilder(new Account(Keypair.random().publicKey(), '1'), {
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

    const signedXdr = await adapter.signTransaction(tx, 'testnet');
    expect(signedXdr).toBe('mock_signed_xdr');
    expect(mockTx).toHaveBeenCalledWith({
      xdr: tx.toXDR(),
      network: 'testnet',
    });
  });
});
