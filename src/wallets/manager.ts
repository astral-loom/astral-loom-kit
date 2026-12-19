import { Transaction } from '@stellar/stellar-sdk';
import { CustomNetworkName } from '../network';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';
import { WalletAdapter } from './adapters';
import type { WalletSessionStore } from './session';
import type { WatchableWalletAdapter } from './watcher';

/** A wallet registered with {@link WalletManager}. */
export interface WalletRegistryEntry {
  /** Unique identifier passed to `connect()`. */
  id: string;
  /** Human readable name for wallet pickers. */
  name: string;
  adapter: WalletAdapter;
}

/** Events delivered to {@link WalletManager.subscribe} listeners. */
export type WalletManagerEvent =
  | { type: 'connect'; walletId: string; publicKey: string }
  | { type: 'disconnect'; walletId: string }
  | { type: 'error'; walletId: string | null; error: StellarKitError }
  | { type: 'accountChanged'; walletId: string; publicKey: string };

/** Listener registered with {@link WalletManager.subscribe}. */
export type WalletManagerListener = (event: WalletManagerEvent) => void;

/** Options for {@link WalletManager}. */
export interface WalletManagerOptions {
  /** Persists the active wallet so `autoReconnect()` can restore it. */
  sessionStore?: WalletSessionStore;
  /** Network recorded in the session. Defaults to testnet. */
  network?: CustomNetworkName;
}

interface ActiveWallet {
  entry: WalletRegistryEntry;
  publicKey: string;
  unbind: Array<() => void>;
}

/** Adapters that can tell availability apart from being connected. */
type ProbeableAdapter = WalletAdapter & { isAvailable?: () => Promise<boolean> };

function superseded(): StellarKitError {
  return new StellarKitError(
    StellarErrorCode.ABORTED,
    'Wallet connection was superseded by a newer request.',
  );
}

/**
 * Single point of control for several wallet adapters: discovery, switching and
 * state subscriptions. When `connect()` calls overlap, the latest one wins.
 *
 * @example
 * ```ts
 * const manager = new WalletManager([
 *   { id: 'freighter', name: 'Freighter', adapter: new FreighterAdapter() },
 *   { id: 'xbull', name: 'xBull', adapter: new XBullAdapter() },
 * ]);
 * const unsubscribe = manager.subscribe((event) => render(event));
 * await manager.connect('freighter');
 * ```
 */
export class WalletManager {
  private readonly wallets = new Map<string, WalletRegistryEntry>();
  private readonly subscriptions = new Set<{ listener: WalletManagerListener }>();
  private active: ActiveWallet | null = null;
  private releasing: Promise<void> = Promise.resolve();
  private pending: { id: string; promise: Promise<string> } | null = null;
  private targetId: string | null = null;
  private generation = 0;
  private readonly sessionStore: WalletSessionStore | undefined;
  private readonly network: CustomNetworkName;

  /**
   * @param wallets - Registry of wallets with unique ids.
   * @param options - Optional session persistence.
   * @throws StellarKitError with `INVALID_INPUT` on an empty or duplicate id.
   */
  constructor(wallets: WalletRegistryEntry[], options: WalletManagerOptions = {}) {
    this.sessionStore = options.sessionStore;
    this.network = options.network ?? 'testnet';
    for (const entry of wallets) {
      if (!entry.id || this.wallets.has(entry.id)) {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          `Wallet ids must be unique and non-empty: "${entry.id}".`,
        );
      }
      this.wallets.set(entry.id, entry);
    }
  }

  /**
   * Probes every wallet in parallel. A probe that throws counts as unavailable.
   *
   * @returns The available entries, in registry order.
   */
  async detectAvailable(): Promise<WalletRegistryEntry[]> {
    const entries = [...this.wallets.values()];
    const available = await Promise.all(
      entries.map(async (entry) => {
        try {
          const adapter = entry.adapter as ProbeableAdapter;
          return await (adapter.isAvailable ? adapter.isAvailable() : adapter.isConnected());
        } catch {
          return false;
        }
      }),
    );
    return entries.filter((_, index) => available[index]);
  }

  /**
   * Connects a wallet, disconnecting the previously active one first.
   *
   * @param walletId - Id of a registered wallet.
   * @returns The wallet's public key.
   * @throws StellarKitError with `INVALID_INPUT` for an unknown id, `ABORTED` if
   * a newer `connect()` or `disconnect()` replaced this one, or the adapter's error.
   */
  connect(walletId: string): Promise<string> {
    if (this.pending?.id === walletId) return this.pending.promise;
    const entry = this.wallets.get(walletId);
    if (!entry) {
      const error = new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        `Unknown wallet id: "${walletId}".`,
      );
      this.emit({ type: 'error', walletId, error });
      return Promise.reject(error);
    }

    const generation = ++this.generation;
    this.targetId = walletId;
    const promise = this.activate(entry, generation).finally(() => {
      if (this.pending?.promise === promise) this.pending = null;
    });
    this.pending = { id: walletId, promise };
    return promise;
  }

  /** Disconnects the active wallet and cancels any connection still in progress. */
  async disconnect(): Promise<void> {
    this.generation += 1;
    this.targetId = null;
    this.pending = null;
    this.sessionStore?.clear();
    await this.release();
  }

  /**
   * Restores the stored session without prompting: it calls the adapter's
   * `isConnected()` and `getPublicKey()`, never `connect()`. Records that are
   * expired, corrupted, for an unknown wallet, another network or another
   * account are cleared. A wallet that is merely not ready keeps its record.
   *
   * @returns The restored public key, or `null` when nothing was restored.
   */
  async autoReconnect(): Promise<string | null> {
    if (this.active) return this.active.publicKey;
    if (this.pending) return null;
    const session = this.sessionStore?.load();
    if (!session) return null;
    const entry = this.wallets.get(session.walletId);
    if (!entry || session.network !== this.network) {
      this.sessionStore?.clear();
      return null;
    }

    const generation = this.generation;
    try {
      await this.releasing;
      if (!(await entry.adapter.isConnected())) return null;
      const publicKey = await entry.adapter.getPublicKey();
      // An explicit connect() or disconnect() in the meantime takes precedence.
      if (generation !== this.generation || !publicKey) return null;
      if (publicKey !== session.publicKey) {
        this.sessionStore?.clear();
        return null;
      }
      // Not persisted again, so that reloading does not extend the TTL.
      if (!this.active) this.adopt(entry, publicKey, false);
      return publicKey;
    } catch (error) {
      this.fail(entry.id, error);
      return null;
    }
  }

  /** The active wallet, or `null` when none is connected. */
  getActiveWallet(): WalletRegistryEntry | null {
    return this.active?.entry ?? null;
  }

  /** Public key of the active wallet, emitting `accountChanged` if it moved. */
  async getPublicKey(): Promise<string | null> {
    const active = this.active;
    if (!active) return null;
    try {
      const publicKey = await active.entry.adapter.getPublicKey();
      if (this.active !== active) return null;
      if (publicKey) this.setPublicKey(active, publicKey);
      return publicKey;
    } catch (error) {
      throw this.fail(active.entry.id, error);
    }
  }

  /**
   * Signs with the active wallet.
   *
   * @throws StellarKitError with `BAD_AUTH` when no wallet is connected, or the
   * adapter's error.
   */
  async signTransaction(transaction: Transaction, network: CustomNetworkName): Promise<string> {
    const active = this.active;
    if (!active) {
      throw this.fail(
        null,
        new StellarKitError(StellarErrorCode.BAD_AUTH, 'No wallet is connected.', undefined, {
          suggestedAction: 'Connect a wallet before signing.',
        }),
      );
    }
    try {
      return await active.entry.adapter.signTransaction(transaction, network);
    } catch (error) {
      throw this.fail(active.entry.id, error);
    }
  }

  /**
   * Subscribes to wallet events. Errors thrown by a listener are ignored.
   *
   * @returns A function that removes this subscription.
   */
  subscribe(listener: WalletManagerListener): () => void {
    const subscription = { listener };
    this.subscriptions.add(subscription);
    return () => {
      this.subscriptions.delete(subscription);
    };
  }

  private async activate(entry: WalletRegistryEntry, generation: number): Promise<string> {
    if (this.active && this.active.entry.id !== entry.id) await this.release();
    else await this.releasing;
    if (generation !== this.generation) throw superseded();

    let publicKey: string;
    try {
      publicKey = await entry.adapter.connect();
    } catch (error) {
      if (generation !== this.generation) throw superseded();
      throw this.fail(entry.id, error);
    }

    if (generation !== this.generation) {
      // Do not leave a wallet connected that nobody asked for any more.
      if (this.targetId !== entry.id) await this.disconnectAdapter(entry);
      throw superseded();
    }
    this.adopt(entry, publicKey);
    return publicKey;
  }

  private persist(walletId: string, publicKey: string): void {
    try {
      this.sessionStore?.save({ walletId, publicKey, network: this.network });
    } catch (error) {
      // An unstorable key must not fail a connection that already succeeded.
      this.sessionStore?.clear();
      this.fail(walletId, error);
    }
  }

  private adopt(entry: WalletRegistryEntry, publicKey: string, persist = true): void {
    if (this.active?.entry.id === entry.id) {
      this.setPublicKey(this.active, publicKey);
      if (persist) this.persist(entry.id, publicKey);
      return;
    }
    const active: ActiveWallet = { entry, publicKey, unbind: [] };
    this.active = active;

    const adapter = entry.adapter as WatchableWalletAdapter;
    const account = adapter.onAccountChange?.((next) => {
      if (this.active === active && next) this.setPublicKey(active, next);
    });
    const dropped = adapter.onDisconnect?.(() => {
      if (this.active !== active) return;
      this.detach();
      this.sessionStore?.clear();
      this.emit({ type: 'disconnect', walletId: entry.id });
    });
    for (const handle of [account, dropped]) {
      if (typeof handle === 'function') active.unbind.push(handle);
      else if (handle) active.unbind.push(() => handle.unsubscribe());
    }
    if (persist) this.persist(entry.id, publicKey);
    this.emit({ type: 'connect', walletId: entry.id, publicKey });
  }

  private setPublicKey(active: ActiveWallet, publicKey: string): void {
    if (active.publicKey === publicKey) return;
    active.publicKey = publicKey;
    this.persist(active.entry.id, publicKey);
    this.emit({ type: 'accountChanged', walletId: active.entry.id, publicKey });
  }

  /** Forgets the active wallet and its adapter listeners, without disconnecting it. */
  private detach(): void {
    for (const unbind of this.active?.unbind ?? []) {
      try {
        unbind();
      } catch {
        // Every listener gets a chance to be removed.
      }
    }
    this.active = null;
  }

  private release(): Promise<void> {
    const active = this.active;
    if (!active) return this.releasing;
    this.detach();
    this.sessionStore?.clear();
    this.releasing = this.releasing
      .then(() => this.disconnectAdapter(active.entry))
      .then(() => this.emit({ type: 'disconnect', walletId: active.entry.id }));
    return this.releasing;
  }

  private async disconnectAdapter(entry: WalletRegistryEntry): Promise<void> {
    try {
      await entry.adapter.disconnect?.();
    } catch (error) {
      this.fail(entry.id, error);
    }
  }

  /** Maps an error, reports it to subscribers and returns it. */
  private fail(walletId: string | null, error: unknown): StellarKitError {
    const mapped = mapStellarError(error);
    this.emit({ type: 'error', walletId, error: mapped });
    return mapped;
  }

  private emit(event: WalletManagerEvent): void {
    for (const { listener } of [...this.subscriptions]) {
      try {
        listener(event);
      } catch {
        // A faulty subscriber must not break wallet state.
      }
    }
  }
}
