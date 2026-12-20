import { describe, expect, it, vi } from 'vitest';
import { Horizon, Networks, rpc } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';
import { NETWORK_PRESETS, getNetwork } from '../network';
import {
  AVAILABLE_NETWORKS,
  createNetworkSnapshot,
  normalizeWalletNetwork,
  resolveWalletNetwork,
} from './network';
import type { WalletNetworkSource } from './network';

describe('React network utilities', () => {
  describe('AVAILABLE_NETWORKS', () => {
    it('lists every built-in network preset', () => {
      expect(AVAILABLE_NETWORKS).toEqual(['mainnet', 'testnet', 'futurenet']);
    });
  });

  describe('normalizeWalletNetwork', () => {
    it('returns null for missing or blank values', () => {
      expect(normalizeWalletNetwork(null)).toBeNull();
      expect(normalizeWalletNetwork(undefined)).toBeNull();
      expect(normalizeWalletNetwork('')).toBeNull();
      expect(normalizeWalletNetwork('   ')).toBeNull();
      expect(normalizeWalletNetwork(42 as unknown as string)).toBeNull();
    });

    it('canonicalizes network names and aliases to passphrases', () => {
      expect(normalizeWalletNetwork('TESTNET')).toBe(Networks.TESTNET);
      expect(normalizeWalletNetwork(' mainnet ')).toBe(Networks.PUBLIC);
      expect(normalizeWalletNetwork('public')).toBe(Networks.PUBLIC);
      expect(normalizeWalletNetwork('futurenet')).toBe(Networks.FUTURENET);
      expect(normalizeWalletNetwork(Networks.TESTNET)).toBe(Networks.TESTNET);
    });

    it('preserves custom passphrases verbatim', () => {
      expect(normalizeWalletNetwork('Standalone Network ; February 2017')).toBe(
        'Standalone Network ; February 2017',
      );
    });

    it('reads passphrases and network names from Freighter-style objects', () => {
      expect(
        normalizeWalletNetwork({
          network: 'PUBLIC',
          networkPassphrase: Networks.PUBLIC,
        }),
      ).toBe(Networks.PUBLIC);
      expect(
        normalizeWalletNetwork({
          network: 'TESTNET',
          networkPassphrase: '',
        }),
      ).toBe(Networks.TESTNET);
      expect(
        normalizeWalletNetwork({
          networkDetails: { network: 'futurenet' },
        }),
      ).toBe(Networks.FUTURENET);
      expect(normalizeWalletNetwork({})).toBeNull();
    });

    it('maps embedded wallet error payloads to StellarKitError', () => {
      try {
        normalizeWalletNetwork({ error: 'User rejected network access' });
        throw new Error('Expected normalizeWalletNetwork to throw.');
      } catch (error) {
        expect(error).toBeInstanceOf(StellarKitError);
        expect((error as StellarKitError).code).toBe(StellarErrorCode.USER_REJECTED);
      }
    });
  });

  describe('resolveWalletNetwork', () => {
    it('returns null without a wallet or network method', async () => {
      await expect(resolveWalletNetwork(null)).resolves.toBeNull();
      await expect(resolveWalletNetwork({} as WalletNetworkSource)).resolves.toBeNull();
    });

    it('prefers getWalletNetwork, then getNetwork, then getNetworkDetails', async () => {
      const allMethods = {
        getWalletNetwork: vi.fn().mockResolvedValue(Networks.PUBLIC),
        getNetwork: vi.fn().mockResolvedValue(Networks.TESTNET),
        getNetworkDetails: vi.fn().mockResolvedValue({ networkPassphrase: Networks.FUTURENET }),
      };
      await expect(resolveWalletNetwork(allMethods)).resolves.toBe(Networks.PUBLIC);
      expect(allMethods.getWalletNetwork).toHaveBeenCalledTimes(1);
      expect(allMethods.getNetwork).not.toHaveBeenCalled();

      const standardMethods = {
        getNetwork: vi.fn().mockResolvedValue({ network: 'TESTNET' }),
        getNetworkDetails: vi.fn().mockResolvedValue({ networkPassphrase: Networks.FUTURENET }),
      };
      await expect(resolveWalletNetwork(standardMethods)).resolves.toBe(Networks.TESTNET);
      expect(standardMethods.getNetworkDetails).not.toHaveBeenCalled();

      const detailsOnly = {
        getNetworkDetails: vi.fn().mockResolvedValue({ networkPassphrase: Networks.FUTURENET }),
      };
      await expect(resolveWalletNetwork(detailsOnly)).resolves.toBe(Networks.FUTURENET);
    });

    it('uses a custom resolver ahead of adapter methods', async () => {
      const wallet = {
        getNetwork: vi.fn().mockResolvedValue(Networks.TESTNET),
      };
      const resolver = vi.fn().mockResolvedValue({ networkPassphrase: Networks.PUBLIC });

      await expect(resolveWalletNetwork(wallet, resolver)).resolves.toBe(Networks.PUBLIC);
      expect(resolver).toHaveBeenCalledWith(wallet);
      expect(wallet.getNetwork).not.toHaveBeenCalled();
    });
  });

  describe('createNetworkSnapshot', () => {
    it('creates Horizon and Soroban servers together from the resolved config', () => {
      const snapshot = createNetworkSnapshot('testnet');
      expect(snapshot.network).toBe('testnet');
      expect(snapshot.config).toEqual(NETWORK_PRESETS.testnet);
      expect(snapshot.horizonServer).toBeInstanceOf(Horizon.Server);
      expect(snapshot.sorobanServer).toBeInstanceOf(rpc.Server);
      expect(snapshot.horizonServer.serverURL.toString()).toBe(`${NETWORK_PRESETS.testnet.url}/`);
      expect(snapshot.sorobanServer.serverURL.toString()).toBe(
        `${NETWORK_PRESETS.testnet.rpcUrl}/`,
      );
    });

    it('applies per-network endpoint overrides and allowHttp option', () => {
      const snapshot = createNetworkSnapshot('testnet', {
        testnet: {
          url: 'http://localhost:8000',
          rpcUrl: 'http://localhost:8001',
          allowHttp: true,
        },
      });
      expect(snapshot.config).toEqual(
        getNetwork('testnet', {
          url: 'http://localhost:8000',
          rpcUrl: 'http://localhost:8001',
          allowHttp: true,
        }),
      );
      expect(snapshot.horizonServer.serverURL.origin).toBe('http://localhost:8000');
      expect(snapshot.sorobanServer.serverURL.origin).toBe('http://localhost:8001');
    });

    it('maps invalid endpoint and unknown network failures to StellarKitError', () => {
      expect(() =>
        createNetworkSnapshot('testnet', {
          testnet: { url: 'http://insecure.example.com' },
        }),
      ).toThrowError(StellarKitError);
      expect(() =>
        createNetworkSnapshot('testnet', {
          testnet: { rpcUrl: 'ftp://rpc.example.com' },
        }),
      ).toThrowError(/Only HTTPS endpoints are allowed/);
      expect(() => createNetworkSnapshot('unknown' as unknown as 'testnet')).toThrowError(
        /Unknown network/,
      );
    });
  });
});
