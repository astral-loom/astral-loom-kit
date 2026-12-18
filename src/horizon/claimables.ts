import { Horizon, StrKey } from '@stellar/stellar-sdk';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors/mapper';
import { switchNetwork, type NetworkName } from '../network/config';

export interface ClaimPredicate {
  unconditional?: boolean;
  abs_before?: string;
  abs_before_epoch?: string;
  rel_before?: string;
  not?: ClaimPredicate;
  and?: ClaimPredicate[];
  or?: ClaimPredicate[];
}

export type ClaimPredicateStatus = 'claimable' | 'locked' | 'expired';

export interface ClaimPredicateEvaluation {
  status: ClaimPredicateStatus;
  canClaimNow: boolean;
  nextTransitionAt?: Date;
}

export interface ClaimableBalanceRecord {
  id: string;
  asset: string;
  amount: string;
  sponsor?: string;
  lastModifiedTime: string;
  claimantPredicate: ClaimPredicate;
  evaluation: ClaimPredicateEvaluation;
}

export interface FetchClaimableBalancesOptions {
  claimant: string;
  network: NetworkName;
  limit?: number;
  server?: Horizon.Server;
  /** Optional reference timestamp in milliseconds (defaults to `Date.now()`). */
  nowMs?: number;
}

/**
 * Half-open time interval `[start, end)` in epoch milliseconds during which a predicate is true.
 */
type TimeInterval = [number, number];

function normalizeIntervals(intervals: TimeInterval[]): TimeInterval[] {
  const valid = intervals
    .filter(([start, end]) => start < end)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  if (valid.length === 0) {
    return [];
  }

  const merged: TimeInterval[] = [valid[0]!];
  for (let i = 1; i < valid.length; i++) {
    const [start, end] = valid[i]!;
    const last = merged[merged.length - 1]!;
    if (start <= last[1]) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  }
  return merged;
}

function complementIntervals(intervals: TimeInterval[]): TimeInterval[] {
  const norm = normalizeIntervals(intervals);
  if (norm.length === 0) {
    return [[-Infinity, Infinity]];
  }
  const result: TimeInterval[] = [];
  let cursor = -Infinity;
  for (const [start, end] of norm) {
    if (cursor < start) {
      result.push([cursor, start]);
    }
    cursor = Math.max(cursor, end);
  }
  if (cursor < Infinity) {
    result.push([cursor, Infinity]);
  }
  return result;
}

function intersectIntervals(a: TimeInterval[], b: TimeInterval[]): TimeInterval[] {
  const normA = normalizeIntervals(a);
  const normB = normalizeIntervals(b);
  const result: TimeInterval[] = [];
  let i = 0;
  let j = 0;

  while (i < normA.length && j < normB.length) {
    const [aStart, aEnd] = normA[i]!;
    const [bStart, bEnd] = normB[j]!;
    const start = Math.max(aStart, bStart);
    const end = Math.min(aEnd, bEnd);
    if (start < end) {
      result.push([start, end]);
    }
    if (aEnd < bEnd) {
      i++;
    } else {
      j++;
    }
  }
  return result;
}

function parseTimestampMs(isoOrEpoch: string): number {
  const asNum = Number(isoOrEpoch);
  if (Number.isFinite(asNum) && /^\d+$/.test(isoOrEpoch.trim())) {
    return asNum * 1000;
  }
  const parsed = Date.parse(isoOrEpoch);
  if (Number.isNaN(parsed)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid claim predicate timestamp: ${isoOrEpoch}`,
    );
  }
  return parsed;
}

function predicateToIntervals(predicate: ClaimPredicate, lastModifiedMs: number): TimeInterval[] {
  if (predicate.unconditional === true) {
    return [[-Infinity, Infinity]];
  }

  if (predicate.abs_before_epoch !== undefined) {
    const deadlineMs = Number(predicate.abs_before_epoch) * 1000;
    if (!Number.isFinite(deadlineMs)) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        `Invalid abs_before_epoch value: ${predicate.abs_before_epoch}`,
      );
    }
    return [[-Infinity, deadlineMs]];
  }

  if (predicate.abs_before !== undefined) {
    const deadlineMs = parseTimestampMs(predicate.abs_before);
    return [[-Infinity, deadlineMs]];
  }

  if (predicate.rel_before !== undefined) {
    const offsetSeconds = Number(predicate.rel_before);
    if (!Number.isFinite(offsetSeconds)) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        `Invalid rel_before value: ${predicate.rel_before}`,
      );
    }
    const deadlineMs = lastModifiedMs + offsetSeconds * 1000;
    return [[-Infinity, deadlineMs]];
  }

  if (predicate.not !== undefined) {
    return complementIntervals(predicateToIntervals(predicate.not, lastModifiedMs));
  }

  if (Array.isArray(predicate.and)) {
    if (predicate.and.length === 0) {
      return [[-Infinity, Infinity]];
    }
    let current = predicateToIntervals(predicate.and[0]!, lastModifiedMs);
    for (let i = 1; i < predicate.and.length; i++) {
      current = intersectIntervals(
        current,
        predicateToIntervals(predicate.and[i]!, lastModifiedMs),
      );
    }
    return current;
  }

  if (Array.isArray(predicate.or)) {
    if (predicate.or.length === 0) {
      return [];
    }
    const all: TimeInterval[] = [];
    for (const sub of predicate.or) {
      all.push(...predicateToIntervals(sub, lastModifiedMs));
    }
    return normalizeIntervals(all);
  }

  // Empty predicate object defaults to unconditional in Horizon
  return [[-Infinity, Infinity]];
}

/**
 * Evaluates a Horizon recursive claim predicate (`unconditional`, `abs_before`,
 * `abs_before_epoch`, `rel_before`, `not`, `and`, `or`) at `nowMs` relative to `lastModifiedMs`.
 */
export function evaluateClaimPredicate(
  predicate: ClaimPredicate,
  nowMs: number = Date.now(),
  lastModifiedMs: number = nowMs,
): ClaimPredicateEvaluation {
  const intervals = normalizeIntervals(predicateToIntervals(predicate, lastModifiedMs));

  for (const [start, end] of intervals) {
    if (start <= nowMs && nowMs < end) {
      return {
        status: 'claimable',
        canClaimNow: true,
        ...(Number.isFinite(end) ? { nextTransitionAt: new Date(end) } : {}),
      };
    }
  }

  for (const [start] of intervals) {
    if (start > nowMs && Number.isFinite(start)) {
      return {
        status: 'locked',
        canClaimNow: false,
        nextTransitionAt: new Date(start),
      };
    }
  }

  return {
    status: 'expired',
    canClaimNow: false,
  };
}

function isNotFoundError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) {
    return false;
  }
  const record = err as {
    response?: { status?: number; data?: { status?: number } };
    status?: number;
  };
  return (
    record.response?.status === 404 ||
    record.response?.data?.status === 404 ||
    record.status === 404
  );
}

interface RawHorizonClaimableBalance {
  id: string;
  asset: string;
  amount: string;
  sponsor?: string;
  last_modified_time: string;
  claimants: Array<{
    destination: string;
    predicate: ClaimPredicate;
  }>;
}

/**
 * Fetches claimable balances for a claimant account from Horizon and evaluates
 * each balance's claim predicate into a structured `claimable` / `locked` / `expired` status.
 */
export async function fetchClaimableBalances(
  options: FetchClaimableBalancesOptions,
): Promise<ClaimableBalanceRecord[]> {
  const { claimant, network, limit = 20, server, nowMs = Date.now() } = options;

  if (!StrKey.isValidEd25519PublicKey(claimant)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid Stellar claimant public key: ${claimant}`,
    );
  }

  const horizonServer = server ?? switchNetwork(network);

  try {
    const response = (await horizonServer
      .claimableBalances()
      .claimant(claimant)
      .limit(limit)
      .call()) as unknown as { records?: RawHorizonClaimableBalance[] };

    const records = response.records ?? [];
    return records.map((record) => {
      const claimantEntry = record.claimants.find((c) => c.destination === claimant);
      const predicate: ClaimPredicate = claimantEntry?.predicate ?? { unconditional: true };
      const lastModifiedMs = Date.parse(record.last_modified_time);
      const safeLastModifiedMs = Number.isNaN(lastModifiedMs) ? nowMs : lastModifiedMs;
      const evaluation = evaluateClaimPredicate(predicate, nowMs, safeLastModifiedMs);

      return {
        id: record.id,
        asset: record.asset,
        amount: record.amount,
        ...(record.sponsor !== undefined ? { sponsor: record.sponsor } : {}),
        lastModifiedTime: record.last_modified_time,
        claimantPredicate: predicate,
        evaluation,
      };
    });
  } catch (error) {
    if (isNotFoundError(error)) {
      return [];
    }
    throw mapStellarError(error);
  }
}
