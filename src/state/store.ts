import { NetworkConfig, NetworkName, NetworkOverrides, getNetwork } from '../network';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { WalletAdapter } from '../wallets';

export type WalletConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface WalletState {
  readonly status: WalletConnectionStatus;
  readonly publicKey: string | null;
  readonly adapter: WalletAdapter | null;
  readonly error: StellarKitError | null;
}

export type TrackedTransactionStatus = 'pending' | 'success' | 'failed';

export interface TrackedTransaction {
  readonly hash: string;
  readonly status: TrackedTransactionStatus;
  readonly network: NetworkName;
  readonly createdAt: number;
  readonly updatedAt: number;
  readonly ledger?: number;
  readonly error?: StellarKitError;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

export interface TrackTransactionInput {
  hash: string;
  status?: TrackedTransactionStatus;
  network?: NetworkName;
  ledger?: number;
  error?: unknown;
  metadata?: Record<string, unknown>;
}

export interface StellarStoreSnapshot {
  readonly network: NetworkName;
  readonly networkConfig: Readonly<NetworkConfig>;
  readonly wallet: Readonly<WalletState>;
  readonly transactions: readonly Readonly<TrackedTransaction>[];
}

export interface StellarStoreConfig {
  network?: NetworkName;
  networkOverrides?: NetworkOverrides;
  adapter?: WalletAdapter;
}

export type StellarStoreListener = () => void;

export interface StellarStore {
  getSnapshot(): StellarStoreSnapshot;
  subscribe(listener: StellarStoreListener): () => void;
  setNetwork(network: NetworkName, overrides?: NetworkOverrides): void;
  connectWallet(adapter?: WalletAdapter): Promise<string>;
  disconnectWallet(): Promise<void>;
  trackTransaction(input: TrackTransactionInput): TrackedTransaction;
}

function freezeNetworkConfig(config: NetworkConfig): Readonly<NetworkConfig> {
  return Object.freeze({ ...config });
}

function freezeWalletState(wallet: WalletState): Readonly<WalletState> {
  return Object.freeze({ ...wallet });
}

function freezeTransaction(tx: TrackedTransaction): Readonly<TrackedTransaction> {
  return Object.freeze({
    ...tx,
    ...(tx.metadata ? { metadata: Object.freeze({ ...tx.metadata }) } : {}),
  });
}

function areNetworkConfigsEqual(a: NetworkConfig, b: NetworkConfig): boolean {
  return (
    a.name === b.name &&
    a.url === b.url &&
    a.rpcUrl === b.rpcUrl &&
    a.networkPassphrase === b.networkPassphrase &&
    a.friendbotUrl === b.friendbotUrl
  );
}

/**
 * Creates a zero-dependency observable store holding active Stellar network,
 * wallet state, and tracked transactions.
 *
 * `getSnapshot()` and `subscribe()` are directly compatible with React's
 * `useSyncExternalStore` as well as Vue, Svelte, Solid, and vanilla JS.
 */
export function createStellarStore(initialConfig: StellarStoreConfig = {}): StellarStore {
  const initialNetwork: NetworkName = initialConfig.network ?? 'testnet';
  let initialNetworkConfig: NetworkConfig;
  try {
    initialNetworkConfig = getNetwork(initialNetwork, initialConfig.networkOverrides);
  } catch (error) {
    throw mapStellarError(error);
  }

  let defaultAdapter: WalletAdapter | null = initialConfig.adapter ?? null;

  let snapshot: StellarStoreSnapshot = Object.freeze({
    network: initialNetwork,
    networkConfig: freezeNetworkConfig(initialNetworkConfig),
    wallet: freezeWalletState({
      status: 'disconnected',
      publicKey: null,
      adapter: defaultAdapter,
      error: null,
    }),
    transactions: Object.freeze([] as readonly Readonly<TrackedTransaction>[]),
  });

  const listeners = new Set<StellarStoreListener>();

  function emit(): void {
    // Snapshot listeners before iterating so unsubscribes during emit are safe.
    for (const listener of Array.from(listeners)) {
      if (listeners.has(listener)) {
        listener();
      }
    }
  }

  function updateSnapshot(next: Partial<StellarStoreSnapshot>): void {
    snapshot = Object.freeze({
      network: next.network ?? snapshot.network,
      networkConfig: next.networkConfig ?? snapshot.networkConfig,
      wallet: next.wallet ?? snapshot.wallet,
      transactions: next.transactions ?? snapshot.transactions,
    });
    emit();
  }

  function getSnapshot(): StellarStoreSnapshot {
    return snapshot;
  }

  function subscribe(listener: StellarStoreListener): () => void {
    listeners.add(listener);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      listeners.delete(listener);
    };
  }

  function setNetwork(network: NetworkName, overrides?: NetworkOverrides): void {
    let nextConfig: NetworkConfig;
    try {
      nextConfig = getNetwork(network, overrides);
    } catch (error) {
      throw mapStellarError(error);
    }

    if (
      snapshot.network === network &&
      areNetworkConfigsEqual(snapshot.networkConfig, nextConfig)
    ) {
      return;
    }

    updateSnapshot({
      network,
      networkConfig: freezeNetworkConfig(nextConfig),
    });
  }

  async function connectWallet(adapter?: WalletAdapter): Promise<string> {
    const activeAdapter = adapter ?? snapshot.wallet.adapter ?? defaultAdapter;
    if (!activeAdapter) {
      const err = new StellarKitError(
        StellarErrorCode.WALLET_NOT_INSTALLED,
        'No wallet adapter provided to connectWallet().',
      );
      updateSnapshot({
        wallet: freezeWalletState({
          status: 'error',
          publicKey: null,
          adapter: null,
          error: err,
        }),
      });
      throw err;
    }

    defaultAdapter = activeAdapter;

    updateSnapshot({
      wallet: freezeWalletState({
        status: 'connecting',
        publicKey: snapshot.wallet.publicKey,
        adapter: activeAdapter,
        error: null,
      }),
    });

    try {
      const publicKey = await activeAdapter.connect();
      updateSnapshot({
        wallet: freezeWalletState({
          status: 'connected',
          publicKey,
          adapter: activeAdapter,
          error: null,
        }),
      });
      return publicKey;
    } catch (error) {
      const mapped = mapStellarError(error);
      updateSnapshot({
        wallet: freezeWalletState({
          status: 'error',
          publicKey: null,
          adapter: activeAdapter,
          error: mapped,
        }),
      });
      throw mapped;
    }
  }

  async function disconnectWallet(): Promise<void> {
    const activeAdapter = snapshot.wallet.adapter;
    const alreadyDisconnected =
      snapshot.wallet.status === 'disconnected' &&
      snapshot.wallet.publicKey === null &&
      snapshot.wallet.error === null;

    if (activeAdapter?.disconnect) {
      try {
        await activeAdapter.disconnect();
      } catch (error) {
        const mapped = mapStellarError(error);
        updateSnapshot({
          wallet: freezeWalletState({
            status: 'error',
            publicKey: snapshot.wallet.publicKey,
            adapter: activeAdapter,
            error: mapped,
          }),
        });
        throw mapped;
      }
    }

    if (alreadyDisconnected) {
      return;
    }

    updateSnapshot({
      wallet: freezeWalletState({
        status: 'disconnected',
        publicKey: null,
        adapter: activeAdapter,
        error: null,
      }),
    });
  }

  function trackTransaction(input: TrackTransactionInput): TrackedTransaction {
    const hash = input.hash?.trim();
    if (!hash) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        'Transaction hash must be a non-empty string.',
      );
    }

    const now = Date.now();
    const mappedError = input.error !== undefined ? mapStellarError(input.error) : undefined;
    const existingIndex = snapshot.transactions.findIndex((tx) => tx.hash === hash);

    if (existingIndex >= 0) {
      const existing = snapshot.transactions[existingIndex]!;
      const nextStatus = input.status ?? existing.status;
      const nextNetwork = input.network ?? existing.network;
      const nextLedger = input.ledger ?? existing.ledger;
      const nextError = mappedError ?? existing.error;
      const nextMetadata = input.metadata ?? existing.metadata;

      if (
        existing.status === nextStatus &&
        existing.network === nextNetwork &&
        existing.ledger === nextLedger &&
        existing.error === nextError &&
        input.metadata === undefined
      ) {
        return existing;
      }

      const updated = freezeTransaction({
        hash: existing.hash,
        status: nextStatus,
        network: nextNetwork,
        createdAt: existing.createdAt,
        updatedAt: now,
        ...(nextLedger !== undefined ? { ledger: nextLedger } : {}),
        ...(nextError !== undefined ? { error: nextError } : {}),
        ...(nextMetadata !== undefined ? { metadata: nextMetadata } : {}),
      });

      const nextList = snapshot.transactions.slice();
      nextList[existingIndex] = updated;
      updateSnapshot({
        transactions: Object.freeze(nextList),
      });
      return updated;
    }

    const created = freezeTransaction({
      hash,
      status: input.status ?? 'pending',
      network: input.network ?? snapshot.network,
      createdAt: now,
      updatedAt: now,
      ...(input.ledger !== undefined ? { ledger: input.ledger } : {}),
      ...(mappedError !== undefined ? { error: mappedError } : {}),
      ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
    });

    updateSnapshot({
      transactions: Object.freeze([...snapshot.transactions, created]),
    });
    return created;
  }

  return {
    getSnapshot,
    subscribe,
    setNetwork,
    connectWallet,
    disconnectWallet,
    trackTransaction,
  };
}
