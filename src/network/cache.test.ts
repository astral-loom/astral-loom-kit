import { describe, it, expect, vi } from 'vitest';
import { LoomRequestCache } from '../index';

describe('LoomRequestCache', () => {
  it('refreshes recency and evicts expired entries before a live LRU', async () => {
    let n = 0;
    const load = async () => ++n;
    const cache = new LoomRequestCache({ maxEntries: 2 });
    const clock = vi.spyOn(Date, 'now').mockReturnValue(100);
    try {
      await cache.getOrLoad('a', load);
      await cache.getOrLoad('b', load);
      expect(await cache.getOrLoad('a', load)).toBe(1);
      await cache.getOrLoad('c', load, 10);
      clock.mockReturnValue(110);
      expect(await cache.getOrLoad('b', load)).toBe(4);
      expect(await cache.getOrLoad('a', load)).toBe(1);
      expect(await cache.getOrLoad('c', load)).toBe(5);
    } finally {
      clock.mockRestore();
    }
  });

  it('starts TTL on resolution and reloads at the expiry boundary', async () => {
    const cache = new LoomRequestCache({ ttlMs: 50 });
    const clock = vi.spyOn(Date, 'now').mockReturnValue(0);
    try {
      const load = vi.fn(async () => 1);
      const pending = cache.getOrLoad('slow', load);
      clock.mockReturnValue(100);
      expect(cache.getOrLoad('slow', load)).toBe(pending);
      await pending;
      clock.mockReturnValue(149);
      expect(cache.getOrLoad('slow', load)).toBe(pending);
      clock.mockReturnValue(150);
      await cache.getOrLoad('slow', load);
      expect(load).toHaveBeenCalledTimes(2);
    } finally {
      clock.mockRestore();
    }
  });

  it('supports in-flight only reads with TTL zero', async () => {
    const cache = new LoomRequestCache({ ttlMs: 0 });
    const load = async () => 1;
    const pending = cache.getOrLoad('a', load);
    expect(cache.getOrLoad('a', load)).toBe(pending);
    await pending;
    expect(cache.getOrLoad('a', load)).not.toBe(pending);
  });

  it('does not let a late rejection delete a replacement after prefix invalidation', async () => {
    const cache = new LoomRequestCache();
    const load = async () => 2;
    const other = cache.getOrLoad('other', load);
    const old = cache.getOrLoad('account:1', async () => {
      throw new Error('offline');
    });
    cache.invalidate('account:');
    const fresh = cache.getOrLoad('account:1', load);
    await expect(old).rejects.toThrow('offline');
    expect(cache.getOrLoad('account:1', load)).toBe(fresh);
    expect(cache.getOrLoad('other', load)).toBe(other);
    cache.invalidate();
    expect(cache.getOrLoad('other', load)).not.toBe(other);
  });
});
