import { describe, expect, it, vi } from 'vitest';
import { Keypair, nativeToScVal, rpc } from '@stellar/stellar-sdk';
import { LoomRequestCache } from './cache';
import { readContract } from '../soroban/helpers';
import { StellarErrorCode, StellarKitError } from '../errors';

const VALID_CONTRACT_ID = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('LoomRequestCache', () => {
  it('coalesces 10 concurrent identical readContract() calls into 1 simulateTransaction()', async () => {
    const cache = new LoomRequestCache({ defaultTtlMs: 10_000, maxEntries: 50 });
    const deferred = createDeferred<rpc.Api.SimulateTransactionSuccessResponse>();

    const simulateTransaction = vi.fn().mockReturnValue(deferred.promise);
    const server = { simulateTransaction } as unknown as rpc.Server;

    const calls = Array.from({ length: 10 }, () =>
      readContract<number>({
        contractId: VALID_CONTRACT_ID,
        method: 'decimals',
        args: [nativeToScVal(7, { type: 'u32' })],
        network: 'testnet',
        server,
        cache,
      }),
    );

    expect(simulateTransaction).toHaveBeenCalledTimes(1);

    deferred.resolve({
      id: 'sim-1',
      latestLedger: 100,
      minResourceFee: '100',
      result: {
        retval: nativeToScVal(7, { type: 'u32' }),
        auth: [],
      },
      events: [],
      transactionData: '',
    } as unknown as rpc.Api.SimulateTransactionSuccessResponse);

    const results = await Promise.all(calls);
    expect(results).toEqual(Array(10).fill(7));
    expect(simulateTransaction).toHaveBeenCalledTimes(1);

    // Subsequent call within TTL hits cache without another RPC request
    const repeat = await readContract<number>({
      contractId: VALID_CONTRACT_ID,
      method: 'decimals',
      args: [nativeToScVal(7, { type: 'u32' })],
      network: 'testnet',
      server,
      cache,
    });
    expect(repeat).toBe(7);
    expect(simulateTransaction).toHaveBeenCalledTimes(1);
  });

  it('derives distinct cache keys for different networks, methods, or args', async () => {
    const cache = new LoomRequestCache();
    const simulateTransaction = vi
      .fn()
      .mockResolvedValueOnce({
        id: '1',
        latestLedger: 1,
        minResourceFee: '100',
        result: { retval: nativeToScVal('USDC', { type: 'string' }), auth: [] },
      })
      .mockResolvedValueOnce({
        id: '2',
        latestLedger: 1,
        minResourceFee: '100',
        result: { retval: nativeToScVal('XLM', { type: 'string' }), auth: [] },
      });
    const server = { simulateTransaction } as unknown as rpc.Server;

    const r1 = await readContract<string>({
      contractId: VALID_CONTRACT_ID,
      method: 'symbol',
      args: [nativeToScVal(Keypair.random().publicKey(), { type: 'address' })],
      network: 'testnet',
      server,
      cache,
    });
    const r2 = await readContract<string>({
      contractId: VALID_CONTRACT_ID,
      method: 'symbol',
      args: [nativeToScVal(Keypair.random().publicKey(), { type: 'address' })],
      network: 'testnet',
      server,
      cache,
    });

    expect(r1).toBe('USDC');
    expect(r2).toBe('XLM');
    expect(simulateTransaction).toHaveBeenCalledTimes(2);
  });

  it('does not cache rejected promises so subsequent retries execute fresh', async () => {
    const cache = new LoomRequestCache();
    const simulateTransaction = vi
      .fn()
      .mockResolvedValueOnce({
        id: 'err-1',
        latestLedger: 1,
        error: 'HostError: contract trap',
      })
      .mockResolvedValueOnce({
        id: 'ok-2',
        latestLedger: 2,
        minResourceFee: '100',
        result: { retval: nativeToScVal(42, { type: 'u32' }), auth: [] },
      });
    const server = { simulateTransaction } as unknown as rpc.Server;

    await expect(
      readContract<number>({
        contractId: VALID_CONTRACT_ID,
        method: 'balance',
        network: 'testnet',
        server,
        cache,
      }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof StellarKitError && err.code === StellarErrorCode.SIMULATION_FAILED,
    );

    const retry = await readContract<number>({
      contractId: VALID_CONTRACT_ID,
      method: 'balance',
      network: 'testnet',
      server,
      cache,
    });
    expect(retry).toBe(42);
    expect(simulateTransaction).toHaveBeenCalledTimes(2);
  });

  it('prevents a late rejection from evicting a replacement request after invalidation', async () => {
    const cache = new LoomRequestCache();
    const first = createDeferred<string>();
    const second = createDeferred<string>();

    const p1 = cache.getOrFetch('key:1', () => first.promise);
    cache.invalidate('key:');

    const p2 = cache.getOrFetch('key:1', () => second.promise);

    // First request rejects late — must NOT evict p2 from inFlight
    first.reject(new Error('stale failure'));
    await expect(p1).rejects.toThrow('stale failure');

    // A third caller should coalesce onto p2, not start a third fetch
    const fetcher3 = vi.fn().mockResolvedValue('unexpected');
    const p3 = cache.getOrFetch('key:1', fetcher3);
    expect(fetcher3).not.toHaveBeenCalled();

    second.resolve('fresh-value');
    await expect(p2).resolves.toBe('fresh-value');
    await expect(p3).resolves.toBe('fresh-value');
    expect(cache.get('key:1')).toBe('fresh-value');
  });

  it('evicts expired entries and enforces bounded LRU maxEntries', () => {
    let now = 1_000;
    const cache = new LoomRequestCache({ maxEntries: 2, defaultTtlMs: 500, now: () => now });

    cache.set('a', 1);
    cache.set('b', 2);
    // Access 'a' so 'b' becomes least-recently-used
    expect(cache.get('a')).toBe(1);

    cache.set('c', 3);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
    expect(cache.get('c')).toBe(3);
    expect(cache.size).toBe(2);

    // Advance past TTL
    now += 600;
    expect(cache.get('a')).toBeUndefined();
    expect(cache.get('c')).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('uses the injected Clock for deterministic TTL expiry', () => {
    let currentTime = 1_000;
    const clock = { now: () => currentTime };
    const cache = new LoomRequestCache({ defaultTtlMs: 500, clock });

    cache.set('clock:test', 'value');
    expect(cache.get('clock:test')).toBe('value');

    currentTime = 1_500;
    expect(cache.get('clock:test')).toBeUndefined();
    expect(cache.size).toBe(0);
  });

  it('supports prefix invalidation and full clear', () => {
    const cache = new LoomRequestCache();
    cache.set('readContract:testnet:C1:symbol:[]', 'AAA');
    cache.set('readContract:mainnet:C1:symbol:[]', 'BBB');

    cache.invalidate('readContract:testnet:');
    expect(cache.get('readContract:testnet:C1:symbol:[]')).toBeUndefined();
    expect(cache.get('readContract:mainnet:C1:symbol:[]')).toBe('BBB');

    cache.clear();
    expect(cache.size).toBe(0);
  });

  it('validates constructor options', () => {
    expect(() => new LoomRequestCache({ maxEntries: 0 })).toThrow(RangeError);
    expect(() => new LoomRequestCache({ maxEntries: 1.5 })).toThrow(RangeError);
    expect(() => new LoomRequestCache({ defaultTtlMs: -1 })).toThrow(RangeError);
    expect(() => new LoomRequestCache({ defaultTtlMs: Number.NaN })).toThrow(RangeError);
    expect(() => new LoomRequestCache({ defaultTtlMs: Number.POSITIVE_INFINITY })).toThrow(
      RangeError,
    );
  });

  it('deletes entries on non-positive TTL, updates existing keys, and prunes expired entries in bulk', () => {
    let now = 1_000;
    const cache = new LoomRequestCache({ maxEntries: 3, defaultTtlMs: 100, now: () => now });

    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('a', 3);
    expect(cache.get('a')).toBe(3);
    expect(cache.size).toBe(2);

    cache.set('a', 4, 0);
    expect(cache.get('a')).toBeUndefined();
    cache.set('b', 5, Number.NaN);
    expect(cache.get('b')).toBeUndefined();

    cache.set('c', 6);
    cache.set('d', 7);
    expect(cache.size).toBe(2);

    now += 200;
    expect(cache.size).toBe(0);
  });

  it('tracks in-flight requests and turns synchronous fetcher throws into rejections', async () => {
    const cache = new LoomRequestCache();
    expect(cache.inFlightCount).toBe(0);

    await expect(
      cache.getOrFetch('sync', () => {
        throw new Error('sync boom');
      }),
    ).rejects.toThrow('sync boom');
    expect(cache.inFlightCount).toBe(0);
    expect(cache.get('sync')).toBeUndefined();

    const deferred = createDeferred<string>();
    const pending = cache.getOrFetch('async', () => deferred.promise);
    expect(cache.inFlightCount).toBe(1);
    deferred.resolve('done');
    await expect(pending).resolves.toBe('done');
    expect(cache.inFlightCount).toBe(0);
  });

  it('does not populate cache from stale resolved requests and keeps unrelated in-flight work', async () => {
    const cache = new LoomRequestCache();
    const first = createDeferred<string>();
    const second = createDeferred<string>();
    const p1 = cache.getOrFetch('key:stale', () => first.promise);
    const pOther = cache.getOrFetch('other:key', () => second.promise);
    expect(cache.inFlightCount).toBe(2);

    cache.invalidate('key:');
    expect(cache.inFlightCount).toBe(1);

    first.resolve('stale-value');
    await expect(p1).resolves.toBe('stale-value');
    expect(cache.get('key:stale')).toBeUndefined();

    const third = createDeferred<string>();
    const p3 = cache.getOrFetch('key:stale', () => third.promise);
    expect(cache.inFlightCount).toBe(2);

    second.resolve('other-value');
    await expect(pOther).resolves.toBe('other-value');
    third.resolve('fresh');
    await expect(p3).resolves.toBe('fresh');
    expect(cache.get('key:stale')).toBe('fresh');
  });
});
