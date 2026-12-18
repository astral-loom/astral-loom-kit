import { describe, expect, it, vi } from 'vitest';
import { Keypair, type Horizon } from '@stellar/stellar-sdk';
import { SequenceManager } from './sequence';
import { StellarErrorCode, StellarKitError } from '../errors';

const publicKey = Keypair.random().publicKey(),
  other = Keypair.random().publicKey();
function setup(sequence = '9007199254740993') {
  const loadAccount = vi.fn().mockResolvedValue({ sequence });
  const manager = new SequenceManager({
    network: 'testnet',
    server: { loadAccount } as unknown as Horizon.Server,
  });
  return { manager, loadAccount };
}
describe('SequenceManager', () => {
  it('allocates exact, strictly monotonic sequences to 100 concurrent callers with one initial fetch', async () => {
    const { manager, loadAccount } = setup();
    const sequences = await Promise.all(
      Array.from({ length: 100 }, () => manager.getNextSequence(publicKey)),
    );
    expect(sequences).toEqual(Array.from({ length: 100 }, (_, i) => 9007199254740994n + BigInt(i)));
    expect(new Set(sequences).size).toBe(100);
    expect(loadAccount).toHaveBeenCalledTimes(1);
  });
  it('serializes the entire callback and releases the lock after errors', async () => {
    const { manager } = setup('10');
    let active = 0,
      peak = 0;
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        manager.withSequenceLock(publicKey, async (sequence) => {
          active++;
          peak = Math.max(peak, active);
          await Promise.resolve();
          active--;
          return sequence;
        }),
      ),
    );
    expect(peak).toBe(1);
    expect(results).toEqual(Array.from({ length: 10 }, (_, i) => 11n + BigInt(i)));
    await expect(
      manager.withSequenceLock(publicKey, () => {
        throw new Error('uncertain submission');
      }),
    ).rejects.toBeInstanceOf(StellarKitError);
    // Do not reuse a reservation whose transaction might have reached the network.
    expect(await manager.getNextSequence(publicKey)).toBe(22n);
  });
  it('keeps different accounts independent while one callback waits', async () => {
    const { manager } = setup('10');
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = manager.withSequenceLock(publicKey, async () => {
      await gate;
      return 'first';
    });
    expect(await manager.withSequenceLock(other, async (sequence) => sequence)).toBe(11n);
    release();
    expect(await first).toBe('first');
  });
  it('rolls back only the latest known-unsubmitted allocation, never below the confirmed sequence', async () => {
    const { manager } = setup('10');
    await expect(manager.rollback(publicKey)).rejects.toMatchObject({
      code: StellarErrorCode.INVALID_INPUT,
    });
    const first = await manager.getNextSequence(publicKey);
    const second = await manager.getNextSequence(publicKey);
    await expect(manager.rollback(publicKey, first)).rejects.toMatchObject({
      code: StellarErrorCode.INVALID_INPUT,
    });
    expect(await manager.rollback(publicKey, second)).toBe(first);
    expect(await manager.getNextSequence(publicKey)).toBe(second);
    expect(await manager.rollback(publicKey)).toBe(first);
    expect(await manager.rollback(publicKey)).toBe(10n);
    expect(await manager.rollback(publicKey)).toBe(10n);
  });
  it('explicit sync invalidates optimistic allocations and resumes from the latest chain sequence', async () => {
    const { manager, loadAccount } = setup('10');
    await manager.getNextSequence(publicKey);
    loadAccount.mockResolvedValueOnce({ sequence: '100' });
    expect(await manager.sync(publicKey)).toBe(100n);
    expect(await manager.getNextSequence(publicKey)).toBe(101n);
  });
  it('automatically syncs BAD_SEQUENCE without replaying a possibly side-effecting callback', async () => {
    const { manager, loadAccount } = setup('10');
    loadAccount
      .mockResolvedValueOnce({ sequence: '10' })
      .mockResolvedValueOnce({ sequence: '100' });
    const error = new StellarKitError(StellarErrorCode.BAD_SEQUENCE, 'bad sequence');
    const fn = vi.fn(async () => {
      throw error;
    });
    await expect(manager.withSequenceLock(publicKey, fn)).rejects.toBe(error);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(await manager.getNextSequence(publicKey)).toBe(101n);
  });
  it('drops stale state if recovery sync fails, preserves the original transaction error, and retries loading later', async () => {
    const { manager, loadAccount } = setup('10');
    loadAccount
      .mockResolvedValueOnce({ sequence: '10' })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ sequence: '20' });
    const error = new StellarKitError(StellarErrorCode.BAD_SEQUENCE, 'bad sequence');
    await expect(
      manager.withSequenceLock(publicKey, async () => {
        throw error;
      }),
    ).rejects.toBe(error);
    expect(await manager.getNextSequence(publicKey)).toBe(21n);
  });
  it('validates keys, counter bounds and network failures while releasing locks', async () => {
    const { manager, loadAccount } = setup();
    await expect(manager.getNextSequence('bad')).rejects.toBeInstanceOf(StellarKitError);
    expect(loadAccount).not.toHaveBeenCalled();
    for (const sequence of ['-1', 'not a number', '9223372036854775808']) {
      const invalid = setup(sequence);
      await expect(invalid.manager.getNextSequence(publicKey)).rejects.toBeInstanceOf(
        StellarKitError,
      );
    }
    await expect(
      setup('9223372036854775807').manager.getNextSequence(publicKey),
    ).rejects.toBeInstanceOf(StellarKitError);
    const initial = setup('10');
    initial.loadAccount.mockRejectedValueOnce(new Error('offline'));
    await expect(initial.manager.getNextSequence(publicKey)).rejects.toBeInstanceOf(
      StellarKitError,
    );
    expect(await initial.manager.getNextSequence(publicKey)).toBe(11n);
  });
});
