import { describe, it, expect, vi } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import { ChannelAccountPool, SequenceManager } from './channel-pool';
import { StellarErrorCode, StellarKitError } from '../errors';

function makePool(channelCount: number, leaseTimeoutMs = 100) {
  const keypairs = Array.from({ length: channelCount }, () => Keypair.random());
  const sequenceManager = new SequenceManager();
  for (const keypair of keypairs) {
    sequenceManager.setSequence(keypair.publicKey(), '10');
  }
  const pool = new ChannelAccountPool({
    channels: keypairs,
    sequenceManager,
    leaseTimeoutMs,
    now: () => 1_234,
  });
  return { keypairs, sequenceManager, pool };
}

describe('SequenceManager', () => {
  it('loads sequences lazily and deduplicates concurrent fetches', async () => {
    const keypair = Keypair.random();
    const fetchSequence = vi.fn().mockResolvedValue('100');
    const manager = new SequenceManager({ fetchSequence });

    const [a, b] = await Promise.all([
      manager.getSequence(keypair.publicKey()),
      manager.getSequence(keypair.publicKey()),
    ]);

    expect(a).toBe('100');
    expect(b).toBe('100');
    expect(fetchSequence).toHaveBeenCalledTimes(1);
    expect(manager.getCachedSequence(keypair.publicKey())).toBe('100');
  });

  it('reserves, commits, rolls back, and increments cached sequences', async () => {
    const keypair = Keypair.random();
    const manager = new SequenceManager();
    manager.setSequence(keypair.publicKey(), '50');

    expect(await manager.reserve(keypair.publicKey())).toBe('50');
    expect(manager.getCachedSequence(keypair.publicKey())).toBe('51');
    expect(manager.commit(keypair.publicKey())).toBe('51');

    expect(await manager.reserve(keypair.publicKey())).toBe('51');
    expect(manager.getCachedSequence(keypair.publicKey())).toBe('52');
    expect(manager.rollback(keypair.publicKey())).toBe('51');

    expect(manager.increment(keypair.publicKey())).toBe('52');
    manager.clear(keypair.publicKey());
    expect(manager.has(keypair.publicKey())).toBe(false);
  });

  it('maps sequence loading errors to StellarKitError', async () => {
    const keypair = Keypair.random();
    const manager = new SequenceManager({
      fetchSequence: vi.fn().mockRejectedValue({ response: { status: 503 } }),
    });

    await expect(manager.getSequence(keypair.publicKey())).rejects.toMatchObject({
      code: StellarErrorCode.NETWORK_UNAVAILABLE,
    });
  });
});

describe('ChannelAccountPool', () => {
  it('validates channel configuration and public keys', () => {
    const sequenceManager = new SequenceManager();
    expect(() => new ChannelAccountPool({ channels: [], sequenceManager })).toThrow(
      StellarKitError,
    );

    const keypair = Keypair.random();
    expect(
      () =>
        new ChannelAccountPool({
          channels: [keypair.publicKey(), keypair.publicKey()],
          sequenceManager,
        }),
    ).toThrow(StellarKitError);

    expect(() => new ChannelAccountPool({ channels: ['not-a-key'], sequenceManager })).toThrow(
      StellarKitError,
    );

    expect(
      () =>
        new ChannelAccountPool({
          channels: [keypair.publicKey()],
          sequenceManager,
          leaseTimeoutMs: 0,
        }),
    ).toThrow(StellarKitError);
  });

  it('allows N concurrent leases and queues callers beyond N in FIFO order', async () => {
    const { keypairs, pool } = makePool(2);
    const order: string[] = [];

    const leaseA = await pool.acquire();
    const leaseB = await pool.acquire();
    expect(pool.leasedCount).toBe(2);
    expect(pool.availableCount).toBe(0);

    const waitingFirst = pool.acquire().then((lease) => {
      order.push(`first:${lease.channelId}`);
      return lease;
    });
    const waitingSecond = pool.acquire().then((lease) => {
      order.push(`second:${lease.channelId}`);
      return lease;
    });
    await Promise.resolve();
    expect(pool.pendingCount).toBe(2);

    pool.release(leaseA);
    const leaseC = await waitingFirst;
    expect(leaseC.channelId).toBe(leaseA.channelId);
    expect(pool.pendingCount).toBe(1);

    pool.release(leaseB);
    const leaseD = await waitingSecond;
    expect(leaseD.channelId).toBe(leaseB.channelId);
    expect(pool.pendingCount).toBe(0);
    expect(order).toEqual([`first:${leaseA.channelId}`, `second:${leaseB.channelId}`]);

    pool.release(leaseC);
    pool.release(leaseD);
    expect(pool.availableCount).toBe(2);
    expect(keypairs).toHaveLength(2);
  });

  it('times out queued callers with a typed NETWORK_TIMEOUT error', async () => {
    const { pool } = makePool(1, 25);
    const lease = await pool.acquire();

    await expect(pool.acquire()).rejects.toMatchObject({
      code: StellarErrorCode.NETWORK_TIMEOUT,
    });
    expect(pool.pendingCount).toBe(0);

    pool.release(lease);
  });

  it('increments the sequence on commit and rolls back on failure', async () => {
    const { keypairs, sequenceManager, pool } = makePool(1);
    const channelId = keypairs[0]!.publicKey();

    const committedLease = await pool.acquire();
    expect(committedLease.sequence).toBe('10');
    pool.release(committedLease, { commit: true });
    expect(sequenceManager.getCachedSequence(channelId)).toBe('11');

    const failedLease = await pool.acquire();
    expect(failedLease.sequence).toBe('11');
    pool.release(failedLease, { commit: false });
    expect(sequenceManager.getCachedSequence(channelId)).toBe('11');
  });

  it('always releases channels in withChannel, even when fn throws', async () => {
    const { pool } = makePool(1);

    const value = await pool.withChannel(async (lease) => {
      expect(lease.sequence).toBe('10');
      return 'ok';
    });
    expect(value).toBe('ok');
    expect(pool.availableCount).toBe(1);

    await expect(
      pool.withChannel(async () => {
        throw new Error('pre-submit failure');
      }),
    ).rejects.toMatchObject({
      code: StellarErrorCode.UNKNOWN_ERROR,
      message: 'pre-submit failure',
    });

    expect(pool.availableCount).toBe(1);
    expect(pool.leasedCount).toBe(0);

    // Channel remains reusable after a failed callback.
    const lease = await pool.acquire();
    expect(lease.sequence).toBe('11');
    pool.release(lease);
  });

  it('rejects releasing an inactive or unknown lease', async () => {
    const { pool } = makePool(1);
    const lease = await pool.acquire();
    pool.release(lease);

    expect(() => pool.release(lease)).toThrow(StellarKitError);
    expect(() =>
      pool.release({
        channelId: Keypair.random().publicKey(),
        publicKey: 'x',
        sequence: '1',
        leasedAt: 0,
      }),
    ).toThrow(StellarKitError);
  });
});
