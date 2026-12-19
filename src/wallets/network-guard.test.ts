import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  Account,
  Asset,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from '@stellar/stellar-sdk';
import { FreighterAdapter } from './adapters';
import type { WalletAdapter } from './adapters';
import { assertWalletNetworkMatch, walletNetworkPassphrase } from './network-guard';
import { buildAndSignTransaction } from '../transactions/helpers';
import { StellarErrorCode, StellarKitError } from '../errors';

const freighter = vi.hoisted(() => ({
  isConnected: vi.fn(),
  requestAccess: vi.fn(),
  getAddress: vi.fn(),
  signTransaction: vi.fn(),
  getNetwork: vi.fn(),
}));

vi.mock('@stellar/freighter-api', () => ({ ...freighter, default: freighter }));

function adapterOn(network: string | null | undefined): WalletAdapter {
  const adapter: WalletAdapter = {
    connect: vi.fn(),
    getPublicKey: vi.fn(),
    isConnected: vi.fn(),
    signTransaction: vi.fn().mockResolvedValue('SIGNED_XDR'),
  };
  if (network !== undefined) adapter.getNetwork = vi.fn().mockResolvedValue(network);
  return adapter;
}

function payment(passphrase: string) {
  return new TransactionBuilder(new Account(Keypair.random().publicKey(), '1'), {
    fee: '100',
    networkPassphrase: passphrase,
  })
    .addOperation(
      Operation.payment({
        destination: Keypair.random().publicKey(),
        asset: Asset.native(),
        amount: '1',
      }),
    )
    .setTimeout(60)
    .build();
}

describe('walletNetworkPassphrase', () => {
  it.each([
    ['TESTNET', Networks.TESTNET],
    ['testnet', Networks.TESTNET],
    ['PUBLIC', Networks.PUBLIC],
    ['mainnet', Networks.PUBLIC],
    ['FUTURENET', Networks.FUTURENET],
    [Networks.TESTNET, Networks.TESTNET],
    ['  Test SDF Network ; September 2015  ', Networks.TESTNET],
    ['Custom Network ; 2026', 'Custom Network ; 2026'],
  ])('resolves %j', (reported, passphrase) => {
    expect(walletNetworkPassphrase(reported)).toBe(passphrase);
  });

  it('treats an empty report as unknown', () => {
    expect(walletNetworkPassphrase('')).toBeNull();
    expect(walletNetworkPassphrase('   ')).toBeNull();
  });
});

describe('assertWalletNetworkMatch', () => {
  it('passes when the wallet reports the expected network by name or passphrase', async () => {
    await expect(assertWalletNetworkMatch(adapterOn('TESTNET'), 'testnet')).resolves.toEqual({
      checked: true,
      walletNetworkPassphrase: Networks.TESTNET,
    });
    await expect(assertWalletNetworkMatch(adapterOn(Networks.PUBLIC), 'mainnet')).resolves.toEqual({
      checked: true,
      walletNetworkPassphrase: Networks.PUBLIC,
    });
  });

  it('throws NETWORK_MISMATCH when the wallet is on another network', async () => {
    const error = await assertWalletNetworkMatch(adapterOn('PUBLIC'), 'testnet').catch((e) => e);
    expect(error).toBeInstanceOf(StellarKitError);
    expect(error.code).toBe(StellarErrorCode.NETWORK_MISMATCH);
    expect(error.isRetryable).toBe(false);
    expect(error.message).toContain(Networks.PUBLIC);
    expect(error.message).toContain(Networks.TESTNET);
  });

  it('skips the check when the adapter cannot report its network', async () => {
    await expect(assertWalletNetworkMatch(adapterOn(undefined), 'testnet')).resolves.toEqual({
      checked: false,
      walletNetworkPassphrase: null,
    });
    await expect(assertWalletNetworkMatch(adapterOn(null), 'testnet')).resolves.toEqual({
      checked: false,
      walletNetworkPassphrase: null,
    });
  });

  it('maps an unknown expected network to INVALID_INPUT before asking the wallet', async () => {
    const adapter = adapterOn('TESTNET');
    const error = await assertWalletNetworkMatch(adapter, 'no-such-network').catch((e) => e);
    expect(error).toBeInstanceOf(StellarKitError);
    expect(adapter.getNetwork).not.toHaveBeenCalled();
  });
});

describe('FreighterAdapter.getNetwork', () => {
  beforeEach(() => vi.resetAllMocks());

  it('returns the passphrase Freighter reports', async () => {
    freighter.getNetwork.mockResolvedValue({
      network: 'TESTNET',
      networkPassphrase: Networks.TESTNET,
    });
    await expect(new FreighterAdapter().getNetwork()).resolves.toBe(Networks.TESTNET);
  });

  it('falls back to the network name when no passphrase is given', async () => {
    freighter.getNetwork.mockResolvedValue({ network: 'PUBLIC', networkPassphrase: '' });
    await expect(new FreighterAdapter().getNetwork()).resolves.toBe('PUBLIC');
  });

  it('returns null when Freighter reports an error or throws', async () => {
    freighter.getNetwork.mockResolvedValue({ network: '', networkPassphrase: '', error: 'locked' });
    await expect(new FreighterAdapter().getNetwork()).resolves.toBeNull();
    freighter.getNetwork.mockRejectedValue(new Error('extension gone'));
    await expect(new FreighterAdapter().getNetwork()).resolves.toBeNull();
  });
});

describe('buildAndSignTransaction strictNetworkCheck', () => {
  it('refuses before the wallet is prompted when the networks differ', async () => {
    const adapter = adapterOn('PUBLIC');
    const build = vi.fn(() => payment(Networks.TESTNET));
    const error = await buildAndSignTransaction({
      build,
      adapter,
      network: 'testnet',
      strictNetworkCheck: true,
    }).catch((e) => e);
    expect(error).toBeInstanceOf(StellarKitError);
    expect(error.code).toBe(StellarErrorCode.NETWORK_MISMATCH);
    expect(adapter.signTransaction).not.toHaveBeenCalled();
    expect(build).not.toHaveBeenCalled();
  });

  it('signs when the networks match', async () => {
    const adapter = adapterOn('TESTNET');
    const result = await buildAndSignTransaction({
      build: () => payment(Networks.TESTNET),
      adapter,
      network: 'testnet',
      strictNetworkCheck: true,
    });
    expect(result.signedXdr).toBe('SIGNED_XDR');
  });

  it('signs when the adapter cannot report its network', async () => {
    const adapter = adapterOn(undefined);
    const result = await buildAndSignTransaction({
      build: () => payment(Networks.TESTNET),
      adapter,
      network: 'testnet',
      strictNetworkCheck: true,
    });
    expect(result.signedXdr).toBe('SIGNED_XDR');
  });

  it('does not ask the wallet for its network unless strictNetworkCheck is set', async () => {
    const adapter = adapterOn('PUBLIC');
    await buildAndSignTransaction({
      build: () => payment(Networks.TESTNET),
      adapter,
      network: 'testnet',
    });
    expect(adapter.getNetwork).not.toHaveBeenCalled();
    expect(adapter.signTransaction).toHaveBeenCalledTimes(1);
  });
});
