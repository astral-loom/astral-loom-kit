import { Horizon, Networks, StrKey, rpc } from '@stellar/stellar-sdk';

export type NetworkName = 'mainnet' | 'testnet' | 'futurenet';

export interface NetworkConfig {
  name: NetworkName;
  url: string;
  rpcUrl: string;
  networkPassphrase: string;
  friendbotUrl?: string;
}

export interface NetworkOverrides {
  url?: string;
  rpcUrl?: string;
}

/**
 * Standard Stellar zero/null Ed25519 public key used as a placeholder source
 * account for read-only Soroban transaction simulations.
 */
export const SIMULATION_SOURCE_ACCOUNT = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';

export const NETWORK_PRESETS: Record<NetworkName, NetworkConfig> = {
  mainnet: {
    name: 'mainnet',
    url: 'https://horizon.stellar.org',
    rpcUrl: 'https://mainnet.sorobanrpc.com',
    networkPassphrase: Networks.PUBLIC,
  },
  testnet: {
    name: 'testnet',
    url: 'https://horizon-testnet.stellar.org',
    rpcUrl: 'https://soroban-testnet.stellar.org',
    networkPassphrase: Networks.TESTNET,
    friendbotUrl: 'https://friendbot.stellar.org',
  },
  futurenet: {
    name: 'futurenet',
    url: 'https://horizon-futurenet.stellar.org',
    rpcUrl: 'https://rpc-futurenet.stellar.org',
    networkPassphrase: Networks.FUTURENET,
    friendbotUrl: 'https://friendbot-futurenet.stellar.org',
  },
};

/**
 * Retrieves the network configuration for a given network name,
 * with optional custom Horizon or Soroban RPC URL overrides.
 */
export function getNetwork(name: NetworkName, overrides?: NetworkOverrides): NetworkConfig {
  const config = NETWORK_PRESETS[name];
  if (!config) {
    throw new Error(`Unknown network: ${String(name)}`);
  }
  if (!overrides) {
    return config;
  }
  return {
    ...config,
    ...(overrides.url ? { url: overrides.url } : {}),
    ...(overrides.rpcUrl ? { rpcUrl: overrides.rpcUrl } : {}),
  };
}

/**
 * Returns a configured Horizon Server instance for the given network name.
 */
export function switchNetwork(name: NetworkName, customUrl?: string): Horizon.Server {
  const config = getNetwork(name, customUrl ? { url: customUrl } : undefined);
  return new Horizon.Server(config.url);
}

/**
 * Returns a configured Soroban RPC Server instance for the given network name.
 */
export function createSorobanServer(name: NetworkName, customRpcUrl?: string): rpc.Server {
  const config = getNetwork(name, customRpcUrl ? { rpcUrl: customRpcUrl } : undefined);
  return new rpc.Server(config.rpcUrl);
}

/**
 * Funds a Stellar Ed25519 public key using Friendbot on testnet or futurenet.
 */
export async function fundTestnetAccount(
  publicKey: string,
  network: 'testnet' | 'futurenet' = 'testnet',
): Promise<void> {
  if (!StrKey.isValidEd25519PublicKey(publicKey)) {
    throw new Error(`Invalid Stellar public key: ${publicKey}`);
  }
  const config = getNetwork(network);
  if (!config.friendbotUrl) {
    throw new Error(`Friendbot is not available on ${network}`);
  }
  const response = await fetch(`${config.friendbotUrl}?addr=${encodeURIComponent(publicKey)}`);
  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(
      `Friendbot funding failed (${response.status}): ${body || response.statusText}`,
    );
  }
}
