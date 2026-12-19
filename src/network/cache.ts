import { systemClock, type Clock } from '../utils/clock';

export interface LoomRequestCacheOptions {
  /** Maximum number of resolved entries kept in the cache. Defaults to 256. */
  maxEntries?: number;
  /** Default time-to-live in milliseconds for cached entries. Defaults to 30000ms. */
  defaultTtlMs?: number;
  /** Optional clock function for deterministic testing. Defaults to `Date.now`. */
  now?: () => number;
  /** Optional shared clock for deterministic time-dependent behavior. */
  clock?: Clock;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

/**
 * Bounded LRU + TTL response cache with in-flight promise deduplication.
 * Coalesces concurrent identical requests into a single execution, never caches
 * rejected promises, and ensures late rejections cannot evict replacement entries.
 */
export class LoomRequestCache {
  private readonly maxEntries: number;
  private readonly defaultTtlMs: number;
  private readonly clock: Clock;
  private readonly entries = new Map<string, CacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<unknown>>();

  constructor(options: LoomRequestCacheOptions = {}) {
    const maxEntries = options.maxEntries ?? 256;
    const defaultTtlMs = options.defaultTtlMs ?? 30_000;

    if (!Number.isInteger(maxEntries) || maxEntries < 1) {
      throw new RangeError('LoomRequestCache maxEntries must be a positive integer.');
    }
    if (!Number.isFinite(defaultTtlMs) || defaultTtlMs < 0) {
      throw new RangeError('LoomRequestCache defaultTtlMs must be a non-negative finite number.');
    }

    this.maxEntries = maxEntries;
    this.defaultTtlMs = defaultTtlMs;
    this.clock = options.now ? { now: options.now } : (options.clock ?? systemClock);
  }

  /** Number of currently stored (possibly unexpired) entries in the cache. */
  get size(): number {
    this.pruneExpired();
    return this.entries.size;
  }

  /** Number of currently active in-flight deduplicated requests. */
  get inFlightCount(): number {
    return this.inFlight.size;
  }

  /** Retrieves a non-expired cached value and refreshes its LRU recency. */
  get<T>(key: string): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) {
      return undefined;
    }
    if (entry.expiresAt <= this.clock.now()) {
      this.entries.delete(key);
      return undefined;
    }
    // Refresh LRU order by moving key to the end of the Map.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value as T;
  }

  /** Stores a value with an optional per-entry TTL, evicting expired and LRU entries. */
  set<T>(key: string, value: T, ttlMs?: number): void {
    const effectiveTtl = ttlMs ?? this.defaultTtlMs;
    if (!Number.isFinite(effectiveTtl) || effectiveTtl <= 0) {
      this.entries.delete(key);
      return;
    }

    this.pruneExpired();

    if (this.entries.has(key)) {
      this.entries.delete(key);
    }

    this.entries.set(key, {
      value,
      expiresAt: this.clock.now() + effectiveTtl,
    });

    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) break;
      this.entries.delete(oldestKey);
    }
  }

  /**
   * Returns a cached value if fresh, joins an existing in-flight promise for `key`,
   * or invokes `fetcher` and caches its resolved value. Rejected promises are never cached.
   */
  async getOrFetch<T>(key: string, fetcher: () => Promise<T>, ttlMs?: number): Promise<T> {
    const cached = this.get<T>(key);
    if (cached !== undefined) {
      return cached;
    }

    const existing = this.inFlight.get(key);
    if (existing) {
      return existing as Promise<T>;
    }

    const rawPromise = (() => {
      try {
        return Promise.resolve(fetcher());
      } catch (err) {
        return Promise.reject(err);
      }
    })();

    const promise = rawPromise
      .then((result) => {
        // Only populate cache if this in-flight request has not been invalidated/replaced.
        if (this.inFlight.get(key) === promise) {
          this.set(key, result, ttlMs);
        }
        return result;
      })
      .finally(() => {
        // Only clear inFlight if this exact promise is still the active entry,
        // preventing a late rejection from evicting a newer replacement request.
        if (this.inFlight.get(key) === promise) {
          this.inFlight.delete(key);
        }
      });

    this.inFlight.set(key, promise);
    return promise;
  }

  /**
   * Invalidates cached entries and detaches in-flight entries.
   * When `prefix` is provided, only keys starting with `prefix` are invalidated.
   */
  invalidate(prefix?: string): void {
    if (prefix === undefined) {
      this.entries.clear();
      this.inFlight.clear();
      return;
    }

    for (const key of Array.from(this.entries.keys())) {
      if (key.startsWith(prefix)) {
        this.entries.delete(key);
      }
    }
    for (const key of Array.from(this.inFlight.keys())) {
      if (key.startsWith(prefix)) {
        this.inFlight.delete(key);
      }
    }
  }

  /** Clears all cached and in-flight entries. */
  clear(): void {
    this.invalidate();
  }

  private pruneExpired(): void {
    const current = this.clock.now();
    for (const [key, entry] of this.entries.entries()) {
      if (entry.expiresAt <= current) {
        this.entries.delete(key);
      }
    }
  }
}
