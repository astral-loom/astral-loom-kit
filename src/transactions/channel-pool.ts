import { Keypair, StrKey, type Horizon } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { switchNetwork, type NetworkName } from '../network';

export interface SequenceManagerOptions {
  /** Network used to load account sequences when `fetchSequence` is not provided. */
  network?: NetworkName;
  /** Optional Horizon URL override. */
  horizonUrl?: string;
  /** Explicitly allow plain HTTP Horizon endpoints (defaults to false). */
  allowHttp?: boolean;
  /** Optional preconfigured Horizon server. */
  server?: Horizon.Server;
  /** Optional custom loader used to fetch the current account sequence. */
  fetchSequence?: (publicKey: string) => Promise<string> | string;
}

function invalidInput(message: string): StellarKitError {
  return new StellarKitError(StellarErrorCode.INVALID_INPUT, message);
}

function validatePublicKey(publicKey: string): string {
  if (typeof publicKey !== 'string' || !StrKey.isValidEd25519PublicKey(publicKey)) {
    throw invalidInput(`Invalid Stellar public key: ${String(publicKey)}`);
  }
  return publicKey;
}

function normalizeSequence(sequence: bigint | number | string, label = 'sequence'): bigint {
  let value: bigint;
  try {
    if (typeof sequence === 'number' && !Number.isInteger(sequence)) {
      throw new Error('non-integer');
    }
    value = BigInt(sequence);
  } catch {
    throw invalidInput(`${label} must be a non-negative integer.`);
  }
  if (value < 0n) {
    throw invalidInput(`${label} must be a non-negative integer.`);
  }
  return value;
}

/**
 * Tracks cached account sequence numbers for Stellar accounts, loading them
 * lazily from Horizon when they are not yet known. Supports reserving sequences
 * for in-flight transactions, committing them, and rolling them back on failure.
 */
export class SequenceManager {
  private readonly sequences = new Map<string, bigint>();
  private readonly pendingLoads = new Map<string, Promise<bigint>>();
  private server: Horizon.Server | undefined;
  private readonly fetchSequence: ((publicKey: string) => Promise<string> | string) | undefined;
  private readonly network: NetworkName;
  private readonly horizonUrl: string | undefined;
  private readonly allowHttp: boolean;

  constructor(options: SequenceManagerOptions = {}) {
    this.network = options.network ?? 'testnet';
    this.horizonUrl = options.horizonUrl;
    this.allowHttp = options.allowHttp === true;
    this.server = options.server;
    this.fetchSequence = options.fetchSequence;
  }

  private getServer(): Horizon.Server {
    if (!this.server) {
      // Lazily create the default Horizon server to avoid network configuration
      // work when callers always provide preloaded sequences or fetchSequence.
      this.server = switchNetwork(this.network, this.horizonUrl, this.allowHttp);
    }
    return this.server;
  }

  /** Directly sets a cached sequence for an account. */
  setSequence(publicKey: string, sequence: bigint | number | string): void {
    try {
      const key = validatePublicKey(publicKey);
      this.sequences.set(key, normalizeSequence(sequence));
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /** Returns the cached sequence string if known, otherwise undefined. */
  getCachedSequence(publicKey: string): string | undefined {
    const cached = this.sequences.get(publicKey);
    return cached === undefined ? undefined : cached.toString();
  }

  /** Returns true when a sequence is cached for the account. */
  has(publicKey: string): boolean {
    return this.sequences.has(publicKey);
  }

  /**
   * Returns the current account sequence, loading it from `fetchSequence` or
   * Horizon on first use. Concurrent loads for the same account are deduplicated.
   */
  async getSequence(publicKey: string): Promise<string> {
    const key = validatePublicKey(publicKey);
    const cached = this.sequences.get(key);
    if (cached !== undefined) {
      return cached.toString();
    }

    const existing = this.pendingLoads.get(key);
    if (existing) {
      const value = await existing;
      return value.toString();
    }

    const loadPromise = (async () => {
      try {
        let raw: string;
        if (this.fetchSequence) {
          raw = await this.fetchSequence(key);
        } else {
          const account = await this.getServer().loadAccount(key);
          raw = account.sequenceNumber();
        }
        const value = normalizeSequence(raw, 'Account sequence');
        this.sequences.set(key, value);
        return value;
      } catch (error) {
        throw mapStellarError(error);
      } finally {
        this.pendingLoads.delete(key);
      }
    })();

    this.pendingLoads.set(key, loadPromise);
    const value = await loadPromise;
    return value.toString();
  }

  /**
   * Reserves the next sequence for an account by returning its current sequence
   * and optimistically advancing the cached sequence by one.
   */
  async reserve(publicKey: string): Promise<string> {
    const key = validatePublicKey(publicKey);
    if (!this.sequences.has(key)) {
      await this.getSequence(key);
    }
    const current = this.sequences.get(key);
    if (current === undefined) {
      throw invalidInput(`No sequence available for account ${key}.`);
    }
    this.sequences.set(key, current + 1n);
    return current.toString();
  }

  /** Confirms a previously reserved sequence. The sequence stays advanced. */
  commit(publicKey: string): string {
    const key = validatePublicKey(publicKey);
    const current = this.sequences.get(key);
    if (current === undefined) {
      throw invalidInput(`No reserved sequence for account ${key}.`);
    }
    return current.toString();
  }

  /** Advances the cached sequence by one (for externally managed submissions). */
  increment(publicKey: string): string {
    const key = validatePublicKey(publicKey);
    const current = this.sequences.get(key);
    if (current === undefined) {
      throw invalidInput(`No cached sequence for account ${key}.`);
    }
    const next = current + 1n;
    this.sequences.set(key, next);
    return next.toString();
  }

  /** Rolls back an uncommitted reservation by decrementing the cached sequence. */
  rollback(publicKey: string): string {
    const key = validatePublicKey(publicKey);
    const current = this.sequences.get(key);
    if (current === undefined) {
      throw invalidInput(`No reserved sequence for account ${key}.`);
    }
    const previous = current > 0n ? current - 1n : 0n;
    this.sequences.set(key, previous);
    return previous.toString();
  }

  /** Clears cached sequences for one account, or all accounts when omitted. */
  clear(publicKey?: string): void {
    if (publicKey === undefined) {
      this.sequences.clear();
      this.pendingLoads.clear();
      return;
    }
    this.sequences.delete(publicKey);
    this.pendingLoads.delete(publicKey);
  }
}

export interface ChannelLease {
  /** Channel account public key (same as `publicKey`). */
  channelId: string;
  /** Channel account public key. */
  publicKey: string;
  /** Channel Keypair when the pool was configured with full keypairs. */
  keypair?: Keypair | undefined;
  /** Reserved sequence number for this lease. */
  sequence: string;
  /** Timestamp (ms) when the lease was acquired. */
  leasedAt: number;
}

export interface ChannelAccountPoolOptions {
  /** Channel accounts as Keypair instances or `G...` public keys. */
  channels: Array<Keypair | string>;
  /** Sequence manager used to reserve/commit/rollback channel sequences. */
  sequenceManager: SequenceManager;
  /** Maximum time to wait for a free channel before timing out. Defaults to 30s. */
  leaseTimeoutMs?: number;
  /** Optional clock for deterministic timestamps. */
  now?: () => number;
}

export interface ReleaseChannelOptions {
  /** When true, commits the reserved sequence. When false, rolls it back. Defaults to true. */
  commit?: boolean;
}

interface ChannelEntry {
  publicKey: string;
  keypair?: Keypair;
  leased: boolean;
}

interface PoolWaiter {
  resolve: (lease: ChannelLease) => void;
  reject: (error: StellarKitError) => void;
  timer?: ReturnType<typeof setTimeout>;
  settled: boolean;
}

const DEFAULT_LEASE_TIMEOUT_MS = 30_000;

/**
 * Pool of temporary source accounts ("channel accounts") that can be leased to
 * submit multiple Stellar transactions in parallel without sequence collisions.
 * Callers beyond the number of channels queue in FIFO order.
 */
export class ChannelAccountPool {
  private readonly channels: ChannelEntry[];
  private readonly sequenceManager: SequenceManager;
  private readonly leaseTimeoutMs: number;
  private readonly now: () => number;
  private readonly waiters: PoolWaiter[] = [];

  constructor(options: ChannelAccountPoolOptions) {
    try {
      if (!options || !Array.isArray(options.channels) || options.channels.length === 0) {
        throw invalidInput('ChannelAccountPool requires at least one channel account.');
      }
      if (!options.sequenceManager) {
        throw invalidInput('ChannelAccountPool requires a sequenceManager.');
      }
      const leaseTimeoutMs = options.leaseTimeoutMs ?? DEFAULT_LEASE_TIMEOUT_MS;
      if (!Number.isFinite(leaseTimeoutMs) || leaseTimeoutMs <= 0) {
        throw invalidInput('leaseTimeoutMs must be a positive finite number.');
      }

      const seen = new Set<string>();
      const entries: ChannelEntry[] = [];
      for (const channel of options.channels) {
        let publicKey: string;
        let keypair: Keypair | undefined;
        if (channel instanceof Keypair) {
          keypair = channel;
          publicKey = channel.publicKey();
        } else if (typeof channel === 'string') {
          publicKey = validatePublicKey(channel);
        } else {
          throw invalidInput('Each channel must be a Keypair or a Stellar G... public key.');
        }
        if (seen.has(publicKey)) {
          throw invalidInput(`Duplicate channel account in pool: ${publicKey}`);
        }
        seen.add(publicKey);
        entries.push({ publicKey, ...(keypair === undefined ? {} : { keypair }), leased: false });
      }

      this.channels = entries;
      this.sequenceManager = options.sequenceManager;
      this.leaseTimeoutMs = leaseTimeoutMs;
      this.now = options.now ?? (() => Date.now());
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /** Total number of channel accounts in the pool. */
  get size(): number {
    return this.channels.length;
  }

  /** Number of channels currently leased. */
  get leasedCount(): number {
    return this.channels.filter((channel) => channel.leased).length;
  }

  /** Number of free channels currently available. */
  get availableCount(): number {
    return this.channels.length - this.leasedCount;
  }

  /** Number of callers waiting in the FIFO queue. */
  get pendingCount(): number {
    return this.waiters.length;
  }

  /** Returns the ordered list of channel public keys in the pool. */
  get channelIds(): string[] {
    return this.channels.map((channel) => channel.publicKey);
  }

  private leaseEntry(entry: ChannelEntry): Promise<ChannelLease> {
    entry.leased = true;
    return (async () => {
      try {
        const sequence = await this.sequenceManager.reserve(entry.publicKey);
        return {
          channelId: entry.publicKey,
          publicKey: entry.publicKey,
          ...(entry.keypair === undefined ? {} : { keypair: entry.keypair }),
          sequence,
          leasedAt: this.now(),
        };
      } catch (error) {
        entry.leased = false;
        this.dispatchNext();
        throw mapStellarError(error);
      }
    })();
  }

  /**
   * Acquires a free channel lease. If all channels are busy, the call waits in
   * FIFO order until one is released or `leaseTimeoutMs` elapses.
   */
  async acquire(): Promise<ChannelLease> {
    const free = this.channels.find((channel) => !channel.leased);
    if (free) {
      return this.leaseEntry(free);
    }

    return new Promise<ChannelLease>((resolve, reject) => {
      const waiter: PoolWaiter = { resolve, reject, settled: false };
      waiter.timer = setTimeout(() => {
        if (waiter.settled) return;
        waiter.settled = true;
        const index = this.waiters.indexOf(waiter);
        if (index !== -1) {
          this.waiters.splice(index, 1);
        }
        reject(
          new StellarKitError(
            StellarErrorCode.NETWORK_TIMEOUT,
            `Timed out after ${this.leaseTimeoutMs}ms waiting for an available channel account.`,
            undefined,
            {
              isRetryable: true,
              suggestedAction:
                'Add more channel accounts, increase leaseTimeoutMs, or reduce transaction concurrency.',
            },
          ),
        );
      }, this.leaseTimeoutMs);
      this.waiters.push(waiter);
    });
  }

  /**
   * Releases a lease back to the pool. Commits the reserved sequence by default;
   * pass `{ commit: false }` to roll back a pre-submit failure.
   */
  release(lease: ChannelLease, options: ReleaseChannelOptions = {}): void {
    if (!lease || typeof lease.channelId !== 'string') {
      throw invalidInput('release requires a valid channel lease.');
    }
    const entry = this.channels.find((channel) => channel.publicKey === lease.channelId);
    if (!entry || !entry.leased) {
      throw invalidInput(`Channel lease for ${lease.channelId} is not active.`);
    }
    const commit = options.commit ?? true;
    if (commit) {
      this.sequenceManager.commit(lease.channelId);
    } else {
      this.sequenceManager.rollback(lease.channelId);
    }
    entry.leased = false;
    this.dispatchNext();
  }

  private dispatchNext(): void {
    while (this.waiters.length > 0) {
      const free = this.channels.find((channel) => !channel.leased);
      if (!free) {
        return;
      }
      const waiter = this.waiters.shift();
      if (!waiter || waiter.settled) {
        continue;
      }
      waiter.settled = true;
      if (waiter.timer !== undefined) {
        clearTimeout(waiter.timer);
      }
      this.leaseEntry(free).then(waiter.resolve, waiter.reject);
      return;
    }
  }

  /**
   * Acquires a channel, runs `fn`, and always releases the channel. The sequence
   * is committed when `fn` resolves and rolled back when `fn` throws.
   */
  async withChannel<T>(fn: (lease: ChannelLease) => Promise<T> | T): Promise<T> {
    const lease = await this.acquire();
    let committed = false;
    try {
      const result = await fn(lease);
      committed = true;
      return result;
    } catch (error) {
      throw mapStellarError(error);
    } finally {
      this.release(lease, { commit: committed });
    }
  }
}
