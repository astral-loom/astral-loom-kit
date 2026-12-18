import { Horizon, Networks, StrKey, rpc } from '@stellar/stellar-sdk';
import { mapStellarError } from '../errors';
import { CancellationOptions, createManagedAbortContext } from './abort';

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
  /** Explicitly opt in to plain HTTP endpoints. Defaults to false (HTTPS only). */
  allowHttp?: boolean;
}

/**
 * Validates that an endpoint uses HTTPS. Plain HTTP is rejected unless the
 * caller explicitly opts in with `allowHttp: true`.
 */
function assertSecureEndpoint(endpoint: string, allowHttp: boolean, label: string): void {
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new Error(`Invalid ${label} URL: ${endpoint}`);
  }
  if (parsed.protocol === 'https:') {
    return;
  }
  if (parsed.protocol === 'http:' && allowHttp) {
    return;
  }
  if (parsed.protocol === 'http:') {
    throw new Error(
      `Insecure HTTP ${label} "${endpoint}" is not allowed. Use an HTTPS URL or pass allowHttp: true explicitly.`,
    );
  }
  throw new Error(
    `Unsupported protocol "${parsed.protocol}" for ${label} "${endpoint}". Only HTTPS endpoints are allowed.`,
  );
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
  const allowHttp = overrides.allowHttp === true;
  const resolved: NetworkConfig = {
    ...config,
    ...(overrides.url ? { url: overrides.url } : {}),
    ...(overrides.rpcUrl ? { rpcUrl: overrides.rpcUrl } : {}),
  };
  assertSecureEndpoint(resolved.url, allowHttp, 'Horizon endpoint');
  assertSecureEndpoint(resolved.rpcUrl, allowHttp, 'Soroban RPC endpoint');
  return resolved;
}

/**
 * Returns a configured Horizon Server instance for the given network name.
 */
export function switchNetwork(
  name: NetworkName,
  customUrl?: string,
  allowHttp = false,
): Horizon.Server {
  const overrides: NetworkOverrides = { allowHttp };
  if (customUrl) {
    overrides.url = customUrl;
  }
  const config = getNetwork(name, overrides);
  return new Horizon.Server(config.url, allowHttp ? { allowHttp: true } : undefined);
}

/**
 * Returns a configured Soroban RPC Server instance for the given network name.
 */
export function createSorobanServer(
  name: NetworkName,
  customRpcUrl?: string,
  allowHttp = false,
): rpc.Server {
  const overrides: NetworkOverrides = { allowHttp };
  if (customRpcUrl) {
    overrides.rpcUrl = customRpcUrl;
  }
  const config = getNetwork(name, overrides);
  return new rpc.Server(config.rpcUrl, allowHttp ? { allowHttp: true } : undefined);
}

export type FundTestnetAccountOptions = CancellationOptions;

/**
 * Funds a Stellar Ed25519 public key using Friendbot on testnet or futurenet.
 */
export async function fundTestnetAccount(
  publicKey: string,
  network: 'testnet' | 'futurenet' = 'testnet',
  options?: FundTestnetAccountOptions,
): Promise<void> {
  if (!StrKey.isValidEd25519PublicKey(publicKey)) {
    throw new Error(`Invalid Stellar public key: ${publicKey}`);
  }
  const config = getNetwork(network);
  if (!config.friendbotUrl) {
    throw new Error(`Friendbot is not available on ${network}`);
  }

  const url = `${config.friendbotUrl}?addr=${encodeURIComponent(publicKey)}`;
  const hasCancellation = options?.signal !== undefined || options?.timeoutMs !== undefined;
  const abortCtx = hasCancellation ? createManagedAbortContext(options) : null;
  try {
    abortCtx?.throwIfAborted();
    const fetchPromise = abortCtx ? fetch(url, { signal: abortCtx.signal }) : fetch(url);
    const response = await (abortCtx ? abortCtx.race(fetchPromise) : fetchPromise);
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      throw new Error(
        `Friendbot funding failed (${response.status}): ${body || response.statusText}`,
      );
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Friendbot funding failed')) {
      throw error;
    }
    throw mapStellarError(error);
  } finally {
    abortCtx?.cleanup();
  }
}
