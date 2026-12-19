import { Horizon, Networks, rpc } from '@stellar/stellar-sdk';
import { mapStellarError } from '../errors';
import { NETWORK_PRESETS, getNetwork } from '../network';
import type { NetworkConfig, NetworkName, NetworkOverrides } from '../network';
import type { WalletAdapter } from '../wallets';

/** Networks built into the SDK, in the order they are declared in the presets. */
export const AVAILABLE_NETWORKS: readonly NetworkName[] = Object.freeze(
  Object.keys(NETWORK_PRESETS) as NetworkName[],
);

/** Per-network Horizon and Soroban RPC endpoint overrides. */
export type NetworkOverridesMap = Partial<Record<NetworkName, NetworkOverrides>>;

/** Shape returned by Freighter-style `getNetwork()` / `getNetworkDetails()` calls. */
export interface WalletNetworkInfo {
  network?: string | null;
  networkPassphrase?: string | null;
  networkDetails?: {
    network?: string | null;
    networkPassphrase?: string | null;
  } | null;
  error?: unknown;
}

export type WalletNetworkResult = string | WalletNetworkInfo | null | undefined;

/**
 * Structural interface for wallet adapters or wallet APIs that can report their
 * currently selected Stellar network.
 */
export interface WalletNetworkCapable {
  getNetwork?: () => WalletNetworkResult | Promise<WalletNetworkResult>;
  getWalletNetwork?: () => WalletNetworkResult | Promise<WalletNetworkResult>;
  getNetworkDetails?: () => WalletNetworkResult | Promise<WalletNetworkResult>;
}

export type WalletNetworkSource = WalletAdapter | WalletNetworkCapable;

export type WalletNetworkResolver = (
  wallet: WalletNetworkSource | null,
) => WalletNetworkResult | Promise<WalletNetworkResult>;

/** A consistent set of network config and server instances updated together. */
export interface NetworkSnapshot {
  network: NetworkName;
  config: NetworkConfig;
  horizonServer: Horizon.Server;
  sorobanServer: rpc.Server;
}

const NETWORK_ALIASES: Record<string, string> = {
  mainnet: Networks.PUBLIC,
  public: Networks.PUBLIC,
  pubnet: Networks.PUBLIC,
  testnet: Networks.TESTNET,
  test: Networks.TESTNET,
  futurenet: Networks.FUTURENET,
  future: Networks.FUTURENET,
};

const CANONICAL_PASSPHRASES = new Set<string>(
  Object.values(NETWORK_PRESETS).map((config) => config.networkPassphrase),
);

function canonicalizeNetworkIdentifier(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (CANONICAL_PASSPHRASES.has(trimmed)) {
    return trimmed;
  }
  return NETWORK_ALIASES[trimmed.toLowerCase()] ?? trimmed;
}

/**
 * Converts wallet network names or passphrases into canonical Stellar network
 * passphrases, preserving unknown/custom passphrases verbatim.
 */
export function normalizeWalletNetwork(value: WalletNetworkResult): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string') {
    return canonicalizeNetworkIdentifier(value);
  }
  if (typeof value !== 'object') {
    return null;
  }
  if (value.error) {
    throw mapStellarError(value.error);
  }

  const passphrase = value.networkPassphrase ?? value.networkDetails?.networkPassphrase;
  if (typeof passphrase === 'string') {
    const normalized = canonicalizeNetworkIdentifier(passphrase);
    if (normalized) {
      return normalized;
    }
  }

  const networkName = value.network ?? value.networkDetails?.network;
  if (typeof networkName === 'string') {
    return canonicalizeNetworkIdentifier(networkName);
  }

  return null;
}

async function readAdapterNetwork(wallet: WalletNetworkSource | null | undefined) {
  if (!wallet) {
    return null;
  }
  const capable = wallet as WalletNetworkCapable;
  const method = capable.getWalletNetwork ?? capable.getNetwork ?? capable.getNetworkDetails;
  if (typeof method !== 'function') {
    return null;
  }
  return await method.call(wallet);
}

/**
 * Resolves the active wallet's network to a canonical passphrase. A custom
 * resolver takes precedence over adapter methods (`getWalletNetwork`,
 * `getNetwork`, or `getNetworkDetails`).
 */
export async function resolveWalletNetwork(
  wallet: WalletNetworkSource | null | undefined,
  resolver?: WalletNetworkResolver,
): Promise<string | null> {
  const raw = resolver ? await resolver(wallet ?? null) : await readAdapterNetwork(wallet);
  return normalizeWalletNetwork(raw);
}

/**
 * Builds a fully validated network snapshot. Both server instances are created
 * before the snapshot is returned so a failing endpoint leaves the previous
 * snapshot untouched.
 */
export function createNetworkSnapshot(
  network: NetworkName,
  overrides?: NetworkOverridesMap,
): NetworkSnapshot {
  try {
    const networkOverride = overrides?.[network];
    const config = getNetwork(network, networkOverride);
    const serverOptions = networkOverride?.allowHttp === true ? { allowHttp: true } : undefined;
    const horizonServer = new Horizon.Server(config.url, serverOptions);
    const sorobanServer = new rpc.Server(config.rpcUrl, serverOptions);
    return { network, config, horizonServer, sorobanServer };
  } catch (error) {
    throw mapStellarError(error);
  }
}
