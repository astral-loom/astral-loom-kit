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

  it('rejects plain HTTP horizon and RPC overrides by default', () => {
    expect(() => getNetwork('testnet', { url: 'http://insecure-horizon.example.com' })).toThrow(
      /HTTPS/,
    );
    expect(() => getNetwork('testnet', { rpcUrl: 'http://insecure-rpc.example.com' })).toThrow(
      /HTTPS/,
    );
  });

  it('allows plain HTTP overrides only when allowHttp is explicitly true', () => {
    const config = getNetwork('testnet', {
      url: 'http://localhost:8000',
      rpcUrl: 'http://localhost:8001',
      allowHttp: true,
    });
    expect(config.url).toBe('http://localhost:8000');
    expect(config.rpcUrl).toBe('http://localhost:8001');
    expect(NETWORK_PRESETS.testnet.url).toBe('https://horizon-testnet.stellar.org');
  });

  it('rejects non-HTTP protocols and malformed URLs even when allowHttp is true', () => {
    expect(() => getNetwork('testnet', { url: 'ftp://example.com', allowHttp: true })).toThrow(
      /Only HTTPS endpoints are allowed/,
    );
    expect(() => getNetwork('testnet', { rpcUrl: 'not a url', allowHttp: true })).toThrow(
      /Invalid Soroban RPC endpoint URL/,
    );
  });

  it('enforces HTTPS for switchNetwork and createSorobanServer custom URLs', () => {
    expect(() => switchNetwork('testnet', 'http://insecure-horizon.example.com')).toThrow(/HTTPS/);
    expect(switchNetwork('testnet', 'http://localhost:8000', true)).toBeInstanceOf(Horizon.Server);

    expect(() => createSorobanServer('testnet', 'http://insecure-rpc.example.com')).toThrow(
      /HTTPS/,
    );
    expect(createSorobanServer('testnet', 'http://localhost:8001', true)).toBeInstanceOf(
      rpc.Server,
    );
  });

  it('still accepts HTTPS custom URLs for switchNetwork and createSorobanServer', () => {
    expect(switchNetwork('mainnet', 'https://horizon.example.com')).toBeInstanceOf(Horizon.Server);
    expect(createSorobanServer('mainnet', 'https://rpc.example.com')).toBeInstanceOf(rpc.Server);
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

  it('reports friendbot unavailability on mainnet and falls back to statusText when the body cannot be read', async () => {
    const validKey = Keypair.random().publicKey();

    await expect(fundTestnetAccount(validKey, 'mainnet' as 'testnet')).rejects.toThrow(
      'Friendbot is not available on mainnet',
    );

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
      text: async () => {
        throw new Error('body unavailable');
      },
    } as unknown as Response);

    await expect(fundTestnetAccount(validKey, 'testnet')).rejects.toThrow(
      'Friendbot funding failed (500): Internal Server Error',
    );
  });
});
