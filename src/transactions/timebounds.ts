import type { Horizon } from '@stellar/stellar-sdk';
import { systemClock, type Clock } from '../utils/clock';
import { getNetwork, switchNetwork, type NetworkName } from '../network/config';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors';

export interface SafeTimeboundsOptions {
  network: NetworkName;
  ttlSeconds?: number;
  minTimeOffsetSeconds?: number;
  horizonUrl?: string;
  server?: Horizon.Server;
  /** Local-clock fallback is disabled unless explicitly requested. */
  allowLocalFallback?: boolean;
  now?: () => number;
  clock?: Clock;
}
export interface SafeTimebounds {
  minTime: number;
  maxTime: number;
  referenceTime: number;
  source: 'ledger' | 'local';
  /** Local clock minus ledger close time, including normal ledger-close age. */
  clockSkewSeconds: number | null;
  ledgerClosedAt?: string;
  fallbackReason?: string;
}

export async function computeSafeTimebounds(
  options: SafeTimeboundsOptions,
): Promise<SafeTimebounds> {
  try {
    getNetwork(options.network);
    const ttl = options.ttlSeconds ?? 180,
      offset = options.minTimeOffsetSeconds ?? 0;
    if (!Number.isSafeInteger(ttl) || ttl <= 0 || !Number.isSafeInteger(offset) || offset >= ttl)
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'ttlSeconds must be positive and minTimeOffsetSeconds must be an integer smaller than the TTL.',
      );
    const clock = options.now ? { now: options.now } : (options.clock ?? systemClock);
    let referenceTime: number,
      ledgerClosedAt: string | undefined,
      fallbackReason: string | undefined;
    let source: SafeTimebounds['source'] = 'ledger';
    const server = options.server ?? switchNetwork(options.network, options.horizonUrl);
    try {
      const page = await server.ledgers().order('desc').limit(1).call();
      const closed = page.records[0]?.closed_at;
      if (
        typeof closed !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(
          closed,
        ) ||
        !Number.isFinite(Date.parse(closed)) ||
        new Date(`${closed.slice(0, 10)}T00:00:00Z`).toISOString().slice(0, 10) !==
          closed.slice(0, 10)
      )
        throw new StellarKitError(
          StellarErrorCode.RPC_ERROR,
          'Latest Horizon ledger has no valid closed_at timestamp.',
        );
      ledgerClosedAt = closed;
      referenceTime = Math.floor(Date.parse(closed) / 1000);
    } catch (error) {
      if (options.allowLocalFallback !== true) throw mapStellarError(error);
      source = 'local';
      referenceTime = Math.floor(clock.now() / 1000);
      fallbackReason = mapStellarError(error).message;
    }
    const localTime = Math.floor(clock.now() / 1000);
    const minTime = referenceTime + offset,
      maxTime = referenceTime + ttl;
    if (
      ![localTime, referenceTime, minTime, maxTime].every(Number.isSafeInteger) ||
      minTime < 0 ||
      minTime >= maxTime
    )
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Computed timebounds must be non-negative safe integers with minTime < maxTime.',
      );
    return {
      minTime,
      maxTime,
      referenceTime,
      source,
      clockSkewSeconds: source === 'ledger' ? localTime - referenceTime : null,
      ...(ledgerClosedAt === undefined ? {} : { ledgerClosedAt }),
      ...(fallbackReason === undefined ? {} : { fallbackReason }),
    };
  } catch (error) {
    throw mapStellarError(error);
  }
}
