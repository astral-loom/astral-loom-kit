interface Entry {
  promise: Promise<unknown>;
  expiresAt: number;
}

/** Bounded LRU for idempotent reads. TTL begins when the request succeeds. */
export class LoomRequestCache {
  private readonly entries = new Map<string, Entry>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor({ maxEntries = 100, ttlMs = 5000 } = {}) {
    if (!Number.isSafeInteger(maxEntries) || maxEntries < 1) {
      throw new RangeError('maxEntries must be a positive integer');
    }
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
  }

  getOrLoad<T>(key: string, load: () => Promise<T>, ttlMs = this.ttlMs): Promise<T> {
    const now = Date.now();
    const hit = this.entries.get(key);
    if (hit && hit.expiresAt > now) {
      this.entries.delete(key);
      this.entries.set(key, hit);
      return hit.promise as Promise<T>;
    }

    if (this.entries.size >= this.maxEntries) {
      for (const [k, entry] of this.entries) {
        if (entry.expiresAt <= now) this.entries.delete(k);
      }
      if (this.entries.size >= this.maxEntries) {
        this.entries.delete(this.entries.keys().next().value!);
      }
    }

    const promise = load();
    const entry = { promise, expiresAt: Infinity };
    this.entries.set(key, entry);
    // An invalidation or eviction can replace this key before the request finishes.
    const remove = () => {
      if (this.entries.get(key) === entry) this.entries.delete(key);
    };
    void promise.then(() => {
      if (ttlMs > 0) entry.expiresAt = Date.now() + ttlMs;
      else remove();
    }, remove);
    return promise;
  }

  invalidate(prefix = ''): void {
    for (const key of this.entries.keys()) {
      if (key.startsWith(prefix)) this.entries.delete(key);
    }
  }
}
