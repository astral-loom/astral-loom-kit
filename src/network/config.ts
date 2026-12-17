import { Horizon, Networks, StrKey, rpc } from '@stellar/stellar-sdk';
import { mapStellarError } from '../errors';
import { CancellationOptions, createManagedAbortContext } from './abort';

export type NetworkName = 'mainnet' | 'testnet' | 'futurenet';

/**
 * Built-in network names with strict TypeScript autocomplete, while also
 * accepting registered custom network names (e.g. `'standalone'`, `'private-net'`).
 */
export type CustomNetworkName = NetworkName | (string & {});

export interface NetworkConfig {
  name: CustomNetworkName;
  url: string;
  rpcUrl: string;
  networkPassphrase: string;
  friendbotUrl?: string;
}

export interface RegisterCustomNetworkOptions {
  /** Explicitly allow overwriting built-in `mainnet`, `testnet`, or `futurenet` presets. Defaults to false. */
  allowOverride?: boolean;
  /** Explicitly opt in to plain HTTP endpoints (e.g. local Stellar Quickstart). Defaults to false. */
  allowHttp?: boolean;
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
 * Preset configuration for a local Stellar Quickstart standalone container
 * (`Standalone Network ; February 2017`). Register with `{ allowHttp: true }`.
 */
export const STANDALONE_NETWORK_PRESET: NetworkConfig = {
  name: 'standalone',
  url: 'http://localhost:8000',
  rpcUrl: 'http://localhost:8000/soroban/rpc',
  networkPassphrase: Networks.STANDALONE,
  friendbotUrl: 'http://localhost:8000/friendbot',
};

interface CustomNetworkEntry {
  config: NetworkConfig;
  allowHttp: boolean;
}

const customNetworks = new Map<string, CustomNetworkEntry>();

/**
 * Registers a custom network configuration (e.g. local Stellar Quickstart or a private chain).
 * Built-in presets (`mainnet`, `testnet`, `futurenet`) cannot be overwritten unless
 * `options.allowOverride` is explicitly `true`.
 */
export function registerCustomNetwork(
  name: string,
  config: Omit<NetworkConfig, 'name'> & { name?: string },
  options: RegisterCustomNetworkOptions = {},
): NetworkConfig {
  const normalizedName = name.trim();
  if (!normalizedName) {
    throw new Error('Custom network name must be a non-empty string.');
  }
  if (
    Object.prototype.hasOwnProperty.call(NETWORK_PRESETS, normalizedName) &&
    options.allowOverride !== true
  ) {
    throw new Error(
      `Cannot overwrite built-in network "${normalizedName}" without explicitly setting allowOverride: true.`,
    );
  }
  if (!config.networkPassphrase || !config.networkPassphrase.trim()) {
    throw new Error(`Network "${normalizedName}" must specify a non-empty networkPassphrase.`);
  }

  const allowHttp = options.allowHttp === true;
  assertSecureEndpoint(config.url, allowHttp, 'Horizon endpoint');
  assertSecureEndpoint(config.rpcUrl, allowHttp, 'Soroban RPC endpoint');
  if (config.friendbotUrl) {
    assertSecureEndpoint(config.friendbotUrl, allowHttp, 'Friendbot endpoint');
  }

  const stored: NetworkConfig = {
    name: normalizedName,
    url: config.url,
    rpcUrl: config.rpcUrl,
    networkPassphrase: config.networkPassphrase,
    ...(config.friendbotUrl ? { friendbotUrl: config.friendbotUrl } : {}),
  };

  customNetworks.set(normalizedName, { config: stored, allowHttp });
  return stored;
}

/**
 * Removes a previously registered custom network (or built-in override).
 * Returns `true` if the network was registered and removed, `false` otherwise.
 */
export function unregisterCustomNetwork(name: string): boolean {
  return customNetworks.delete(name.trim());
}

/**
 * Lists all available network names: built-in presets plus registered custom networks.
 */
export function listNetworks(): CustomNetworkName[] {
  const names = new Set<CustomNetworkName>(Object.keys(NETWORK_PRESETS) as NetworkName[]);
  for (const customName of customNetworks.keys()) {
    names.add(customName);
  }
  return Array.from(names);
}

/**
 * Retrieves the network configuration for a given network name,
 * with optional custom Horizon or Soroban RPC URL overrides.
 */
export function getNetwork(name: CustomNetworkName, overrides?: NetworkOverrides): NetworkConfig {
  const customEntry = customNetworks.get(name);
  const config = customEntry?.config ?? NETWORK_PRESETS[name as NetworkName];
  if (!config) {
    throw new Error(`Unknown network: ${String(name)}`);
  }
  if (!overrides) {
    return config;
  }
  const allowHttp = overrides.allowHttp === true || customEntry?.allowHttp === true;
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
  name: CustomNetworkName,
  customUrl?: string,
  allowHttp = false,
): Horizon.Server {
  const customEntry = customNetworks.get(name);
  const effectiveAllowHttp = allowHttp || customEntry?.allowHttp === true;
  const overrides: NetworkOverrides = { allowHttp: effectiveAllowHttp };
  if (customUrl) {
    overrides.url = customUrl;
  }
  const config = getNetwork(name, overrides);
  return new Horizon.Server(config.url, effectiveAllowHttp ? { allowHttp: true } : undefined);
}

/**
 * Returns a configured Soroban RPC Server instance for the given network name.
 */
export function createSorobanServer(
  name: CustomNetworkName,
  customRpcUrl?: string,
  allowHttp = false,
): rpc.Server {
  const customEntry = customNetworks.get(name);
  const effectiveAllowHttp = allowHttp || customEntry?.allowHttp === true;
  const overrides: NetworkOverrides = { allowHttp: effectiveAllowHttp };
  if (customRpcUrl) {
    overrides.rpcUrl = customRpcUrl;
  }
  const config = getNetwork(name, overrides);
  return new rpc.Server(config.rpcUrl, effectiveAllowHttp ? { allowHttp: true } : undefined);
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
