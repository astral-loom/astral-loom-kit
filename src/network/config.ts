import { Horizon } from '@stellar/stellar-sdk';

/**
 * Supported Stellar network names.
 *
 * @example
 * ```ts
 * import type { NetworkName } from 'astral-loom-kit';
 *
 * const network: NetworkName = 'testnet';
 * ```
 */
export type NetworkName = 'mainnet' | 'testnet' | 'futurenet';

/**
 * Connection settings for a Stellar network.
 *
 * @example
 * ```ts
 * import { NETWORK_PRESETS, type NetworkConfig } from 'astral-loom-kit';
 *
 * const config: NetworkConfig = NETWORK_PRESETS.testnet;
 * console.log(config.rpcUrl);
 * ```
 */
export interface NetworkConfig {
  /** Network name. */
  name: NetworkName;
  /** Horizon API base URL. */
  url: string;
  /** Soroban RPC base URL. */
  rpcUrl: string;
  /** Network passphrase used to sign transactions. */
  networkPassphrase: string;
}

/**
 * Preset network configurations for mainnet, testnet and futurenet.
 *
 * @example
 * ```ts
 * import { NETWORK_PRESETS } from 'astral-loom-kit';
 *
 * console.log(NETWORK_PRESETS.testnet.url);
 * ```
 */
export const NETWORK_PRESETS: Record<NetworkName, NetworkConfig> = {
  mainnet: {
    name: 'mainnet',
    url: 'https://horizon.stellar.org',
    rpcUrl: 'https://soroban-rpc.mainnet.stellar.org',
    networkPassphrase: 'Public Global Stellar Network ; September 2015',
  },
  testnet: {
    name: 'testnet',
    url: 'https://horizon-testnet.stellar.org',
    rpcUrl: 'https://soroban-rpc.testnet.stellar.org',
    networkPassphrase: 'Test SDF Network ; September 2015',
  },
  futurenet: {
    name: 'futurenet',
    url: 'https://horizon-futurenet.stellar.org',
    rpcUrl: 'https://rpc-futurenet.stellar.org',
    networkPassphrase: 'Test SDF Future Network ; Fall 2022',
  },
};

/**
 * Retrieves the network configuration for a given network name.
 *
 * @param name - Network name to look up.
 * @returns The matching network configuration.
 * @throws {Error} When the network name is unknown.
 *
 * @example
 * ```ts
 * import { getNetwork } from 'astral-loom-kit';
 *
 * const config = getNetwork('testnet');
 * console.log(config.networkPassphrase);
 * ```
 */
export function getNetwork(name: NetworkName): NetworkConfig {
  const config = NETWORK_PRESETS[name];
  if (!config) {
    throw new Error(`Unknown network: ${name}`);
  }
  return config;
}

/**
 * Returns a configured Horizon Server instance for the given network name.
 *
 * @param name - Network name to connect to.
 * @returns A Horizon server instance for the selected network.
 * @throws {Error} When the network name is unknown.
 *
 * @example
 * ```ts
 * import { switchNetwork } from 'astral-loom-kit';
 *
 * const server = switchNetwork('testnet');
 * const ledger = await server.ledgers().order('desc').limit(1).call();
 * console.log(ledger.records[0].sequence);
 * ```
 */
export function switchNetwork(name: NetworkName): Horizon.Server {
  const config = getNetwork(name);
  return new Horizon.Server(config.url);
}
