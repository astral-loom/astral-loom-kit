import { StrKey } from '@stellar/stellar-sdk';
import type { Horizon } from '@stellar/stellar-sdk';
import { getNetwork, switchNetwork, type NetworkName } from '../network/config';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';

export interface SequenceManagerOptions {
  network: NetworkName;
  horizonUrl?: string;
  server?: Horizon.Server;
}

/** Per-account optimistic sequences. One manager must own all local allocations for an account. */
export class SequenceManager {
  private readonly server: Horizon.Server;
  private readonly sequences = new Map<string, bigint>();
  private readonly confirmed = new Map<string, bigint>();
  private readonly locks = new Map<string, Promise<void>>();

  constructor(options: SequenceManagerOptions) {
    try {
      getNetwork(options.network);
      this.server = options.server ?? switchNetwork(options.network, options.horizonUrl);
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  private async locked<T>(publicKey: string, fn: () => Promise<T>): Promise<T> {
    if (!StrKey.isValidEd25519PublicKey(publicKey))
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Expected a valid Stellar account public key.',
      );
    const previous = this.locks.get(publicKey) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => gate);
    this.locks.set(publicKey, tail);
    await previous;
    try {
      return await fn();
    } catch (error) {
      throw mapStellarError(error);
    } finally {
      release();
      if (this.locks.get(publicKey) === tail) this.locks.delete(publicKey);
    }
  }

  private async reload(publicKey: string): Promise<bigint> {
    const account = await this.server.loadAccount(publicKey);
    if (
      typeof account.sequence !== 'string' ||
      !/^\d+$/.test(account.sequence) ||
      BigInt(account.sequence) > (1n << 63n) - 1n
    )
      throw new StellarKitError(
        StellarErrorCode.RPC_ERROR,
        'Horizon returned an invalid int64 account sequence.',
      );
    const sequence = BigInt(account.sequence);
    this.sequences.set(publicKey, sequence);
    this.confirmed.set(publicKey, sequence);
    return sequence;
  }

  private async allocate(publicKey: string): Promise<bigint> {
    const current = this.sequences.get(publicKey) ?? (await this.reload(publicKey));
    if (current >= (1n << 63n) - 1n)
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Account sequence cannot be incremented beyond int64.',
      );
    const next = current + 1n;
    this.sequences.set(publicKey, next);
    return next;
  }

  /** Actual next TRANSACTION sequence, not the current sourceSequence expected by builders. */
  getNextSequence(publicKey: string): Promise<bigint> {
    return this.locked(publicKey, () => this.allocate(publicKey));
  }

  /** Reload from Horizon; callers must discard outstanding, unsubmitted allocations. */
  sync(publicKey: string): Promise<bigint> {
    return this.locked(publicKey, () => this.reload(publicKey));
  }

  /** Release only the latest allocation, and only when the caller knows it was never submitted. */
  rollback(publicKey: string, expectedSequence?: bigint): Promise<bigint> {
    return this.locked(publicKey, async () => {
      const current = this.sequences.get(publicKey),
        floor = this.confirmed.get(publicKey);
      if (current === undefined || floor === undefined)
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'No sequence has been allocated for this account.',
        );
      if (expectedSequence !== undefined && expectedSequence !== current)
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'Only the latest unsubmitted sequence can be rolled back.',
        );
      const next = current > floor ? current - 1n : floor;
      this.sequences.set(publicKey, next);
      return next;
    });
  }

  /** Serialize allocation AND callback. BAD_SEQUENCE triggers sync, but never automatic replay. */
  withSequenceLock<T>(publicKey: string, fn: (sequence: bigint) => T | Promise<T>): Promise<T> {
    return this.locked(publicKey, async () => {
      const sequence = await this.allocate(publicKey);
      try {
        return await fn(sequence);
      } catch (error) {
        const mapped = mapStellarError(error);
        if (mapped.code === StellarErrorCode.BAD_SEQUENCE) {
          try {
            await this.reload(publicKey);
          } catch {
            this.sequences.delete(publicKey);
            this.confirmed.delete(publicKey);
          }
        }
        // Other errors may follow an uncertain submission: retain the reservation until the
        // caller explicitly rolls back a known pre-submission failure or synchronizes.
        throw mapped;
      }
    });
  }
}
