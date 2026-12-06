import { describe, it, expect, vi, afterEach } from 'vitest';
import { Horizon, Keypair, Networks, rpc } from '@stellar/stellar-sdk';
import {
  NETWORK_PRESETS,
  SIMULATION_SOURCE_ACCOUNT,
  createSorobanServer,
  fundTestnetAccount,
  getNetwork,
  switchNetwork,
} from './config';

describe('Network Configuration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns the official mainnet configuration and valid RPC URL', () => {
    const config = getNetwork('mainnet');
    expect(config.name).toBe('mainnet');
    expect(config.url).toBe('https://horizon.stellar.org');
    expect(config.rpcUrl).toBe('https://mainnet.sorobanrpc.com');
    expect(config.networkPassphrase).toBe(Networks.PUBLIC);
    expect(config.friendbotUrl).toBeUndefined();
  });

  it('returns the official testnet configuration and SDF Soroban RPC URL', () => {
    const config = getNetwork('testnet');
    expect(config.name).toBe('testnet');
    expect(config.url).toBe('https://horizon-testnet.stellar.org');
    expect(config.rpcUrl).toBe('https://soroban-testnet.stellar.org');
    expect(config.networkPassphrase).toBe(Networks.TESTNET);
    expect(config.friendbotUrl).toBe('https://friendbot.stellar.org');
  });

  it('returns the official futurenet configuration matching Stellar SDK', () => {
    const config = getNetwork('futurenet');
    expect(config.name).toBe('futurenet');
    expect(config.url).toBe('https://horizon-futurenet.stellar.org');
    expect(config.rpcUrl).toBe('https://rpc-futurenet.stellar.org');
    expect(config.networkPassphrase).toBe(Networks.FUTURENET);
    expect(config.friendbotUrl).toBe('https://friendbot-futurenet.stellar.org');
  });

  it('supports custom Horizon and RPC URL overrides without mutating presets', () => {
    const custom = getNetwork('mainnet', {
      url: 'https://custom-horizon.example.com',
      rpcUrl: 'https://custom-rpc.example.com',
    });
    expect(custom.url).toBe('https://custom-horizon.example.com');
    expect(custom.rpcUrl).toBe('https://custom-rpc.example.com');
    expect(NETWORK_PRESETS.mainnet.rpcUrl).toBe('https://mainnet.sorobanrpc.com');
  });

  it('throws on unknown network', () => {
    expect(() => getNetwork('invalid' as 'testnet')).toThrow('Unknown network: invalid');
  });

  it('creates Horizon and Soroban RPC server instances', () => {
    const horizon = switchNetwork('testnet');
    expect(horizon).toBeInstanceOf(Horizon.Server);

    const soroban = createSorobanServer('testnet');
    expect(soroban).toBeInstanceOf(rpc.Server);

    const customSoroban = createSorobanServer('mainnet', 'https://custom-rpc.example.com');
    expect(customSoroban).toBeInstanceOf(rpc.Server);
  });

  it('exports the canonical Stellar zero simulation source account', () => {
    expect(SIMULATION_SOURCE_ACCOUNT).toBe(
      'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
    );
  });

  it('funds a valid Ed25519 public key via Friendbot and rejects invalid keys', async () => {
    const validKey = Keypair.random().publicKey();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({ ok: true, status: 200 } as Response);

    await expect(fundTestnetAccount(validKey, 'testnet')).resolves.toBeUndefined();
    expect(fetchSpy).toHaveBeenCalledWith(
      `https://friendbot.stellar.org?addr=${encodeURIComponent(validKey)}`,
    );

    await expect(fundTestnetAccount('NOT_A_KEY', 'testnet')).rejects.toThrow(
      'Invalid Stellar public key',
    );

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      text: async () => 'already funded',
    } as Response);
    await expect(fundTestnetAccount(validKey, 'futurenet')).rejects.toThrow(
      'Friendbot funding failed (400): already funded',
    );
  });
});
