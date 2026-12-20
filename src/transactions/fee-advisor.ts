import type { Horizon } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { LoomRequestCache, switchNetwork, type NetworkName } from '../network';

export type FeeTier = 'economy' | 'standard' | 'priority';

/** Default maximum total fee recommendation per transaction (1 XLM in stroops). */
export const DEFAULT_MAX_FEE_CAP_STROOPS = 10_000_000n;

/** Default Soroban resource-fee headroom buffer (2000 bps = 20%). */
export const DEFAULT_RESOURCE_HEADROOM_BPS = 2_000;

/** Default cache TTL for Horizon fee stats (10 seconds). */
export const DEFAULT_FEE_STATS_CACHE_TTL_MS = 10_000;

/** Default ledger capacity usage threshold that marks the network as congested. */
export const DEFAULT_CONGESTION_THRESHOLD = 0.8;

const BPS_DENOMINATOR = 10_000n;

export interface FeeAdvisorOptions {
  /** Network used to create a Horizon server when `server` is not provided. */
  network?: NetworkName;
  /** Optional custom Horizon URL override. */
  horizonUrl?: string;
  /** Explicitly allow plain HTTP Horizon endpoints (defaults to false). */
  allowHttp?: boolean;
  /** Optional preconfigured Horizon server (useful for tests or custom transports). */
  server?: Horizon.Server;
  /** Maximum total fee recommendation in stroops. Defaults to 10,000,000 stroops (1 XLM). */
  maxFeeCapStroops?: bigint | number | string;
  /** Short time-to-live for cached Horizon `feeStats()` responses in milliseconds. */
  cacheTtlMs?: number;
  /** Ledger capacity usage ratio at or above which the network is considered congested. */
  congestionThreshold?: number;
  /** Optional clock for deterministic cache testing. */
  now?: () => number;
}

export interface ClassicFeeEstimateParams {
  tier: FeeTier;
  opCount: number;
}

export interface ClassicFeeEstimate {
  tier: FeeTier;
  opCount: number;
  /** Recommended fee per operation in stroops after applying the cap. */
  feePerOpStroops: bigint;
  /** Recommended total classic inclusion fee in stroops after applying the cap. */
  totalFeeStroops: bigint;
  /** Uncapped total classic fee before `maxFeeCapStroops` is applied. */
  uncappedTotalFeeStroops: bigint;
  /** True when the cap reduced the recommendation. */
  capped: boolean;
  /** Horizon percentile used for this tier. */
  percentile: 'p50' | 'p90' | 'p99';
  /** True when the network is currently congested. */
  networkCongested: boolean;
}

export interface SorobanSimulationFeeInput {
  /** `minResourceFee` from a simulation result (stroops as string). */
  minResourceFee?: string | bigint | number;
  /** Alternative nested simulation response shape. */
  simulation?: {
    minResourceFee?: string | bigint | number;
  };
}

export interface SorobanTotalFeeEstimateParams {
  simulation: SorobanSimulationFeeInput;
  tier: FeeTier;
  /** Extra buffer applied to the Soroban resource fee in basis points. */
  resourceHeadroomBps?: number;
}

export interface SorobanTotalFeeEstimate {
  tier: FeeTier;
  percentile: 'p50' | 'p90' | 'p99';
  /** Classic inclusion fee for the single Soroban operation (stroops). */
  inclusionFeeStroops: bigint;
  /** Minimum Soroban resource fee reported by simulation (stroops). */
  minResourceFeeStroops: bigint;
  /** Headroom buffer applied to the resource fee (basis points). */
  resourceHeadroomBps: number;
  /** Buffered total resource fee (minimum + headroom) in stroops. */
  bufferedResourceFeeStroops: bigint;
  /** Combined uncapped total (inclusion + buffered resource) in stroops. */
  uncappedTotalFeeStroops: bigint;
  /** Final recommended total fee after applying `maxFeeCapStroops`. */
  totalFeeStroops: bigint;
  /** True when the cap reduced the recommendation. */
  capped: boolean;
  networkCongested: boolean;
}

interface HorizonFeeStatsLike {
  last_ledger_base_fee?: unknown;
  ledger_capacity_usage?: unknown;
  fee_charged?: Record<string, unknown>;
  max_fee?: Record<string, unknown>;
}

const TIER_PERCENTILE: Record<FeeTier, 'p50' | 'p90' | 'p99'> = {
  economy: 'p50',
  standard: 'p90',
  priority: 'p99',
};

function invalidInput(message: string): StellarKitError {
  return new StellarKitError(StellarErrorCode.INVALID_INPUT, message);
}

function parseBigIntStroops(value: unknown, label: string): bigint {
  let parsed: bigint;
  try {
    if (typeof value === 'number') {
      if (!Number.isFinite(value) || !Number.isInteger(value)) {
        throw new Error('non-integer');
      }
      parsed = BigInt(value);
    } else if (typeof value === 'bigint') {
      parsed = value;
    } else if (typeof value === 'string' && value.trim() !== '') {
      parsed = BigInt(value.trim());
    } else {
      throw new Error('invalid type');
    }
  } catch {
    throw invalidInput(`${label} must be a non-negative integer stroop amount.`);
  }
  if (parsed < 0n) {
    throw invalidInput(`${label} must be a non-negative integer stroop amount.`);
  }
  return parsed;
}

function parseOptionalStroops(value: unknown): bigint | undefined {
  try {
    return parseBigIntStroops(value, 'fee');
  } catch {
    return undefined;
  }
}

function validateTier(tier: FeeTier): void {
  if (tier !== 'economy' && tier !== 'standard' && tier !== 'priority') {
    throw invalidInput(`Unknown fee tier: ${String(tier)}`);
  }
}

function validateNonNegativeInteger(value: number, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw invalidInput(`${label} must be a non-negative integer.`);
  }
  return value;
}

function extractMinResourceFee(simulation: SorobanSimulationFeeInput): bigint {
  if (!simulation || typeof simulation !== 'object') {
    throw invalidInput('simulation must include a minResourceFee value.');
  }
  const raw =
    simulation.minResourceFee !== undefined
      ? simulation.minResourceFee
      : simulation.simulation?.minResourceFee;
  if (raw === undefined || raw === null) {
    throw invalidInput('simulation must include a minResourceFee value.');
  }
  return parseBigIntStroops(raw, 'minResourceFee');
}

/**
 * Recommends resilient transaction fees for classic and Soroban transactions by
 * combining Horizon `feeStats()` percentiles with Soroban resource-fee headroom
 * and a configurable surge cap. All fee math uses `BigInt` stroops.
 */
export class FeeAdvisor {
  private readonly server: Horizon.Server;
  private readonly maxFeeCapStroops: bigint;
  private readonly congestionThreshold: number;
  private readonly cache: LoomRequestCache;

  constructor(options: FeeAdvisorOptions = {}) {
    try {
      const capOption = options.maxFeeCapStroops ?? DEFAULT_MAX_FEE_CAP_STROOPS;
      const maxFeeCapStroops = parseBigIntStroops(capOption, 'maxFeeCapStroops');
      if (maxFeeCapStroops <= 0n) {
        throw invalidInput('maxFeeCapStroops must be greater than zero.');
      }
      const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_FEE_STATS_CACHE_TTL_MS;
      if (!Number.isFinite(cacheTtlMs) || cacheTtlMs < 0) {
        throw invalidInput('cacheTtlMs must be a non-negative finite number.');
      }
      const congestionThreshold = options.congestionThreshold ?? DEFAULT_CONGESTION_THRESHOLD;
      if (
        !Number.isFinite(congestionThreshold) ||
        congestionThreshold <= 0 ||
        congestionThreshold > 1
      ) {
        throw invalidInput('congestionThreshold must be a number greater than 0 and at most 1.');
      }

      this.maxFeeCapStroops = maxFeeCapStroops;
      this.congestionThreshold = congestionThreshold;
      this.cache = new LoomRequestCache({
        defaultTtlMs: cacheTtlMs,
        maxEntries: 8,
        ...(options.now === undefined ? {} : { now: options.now }),
      });
      this.server =
        options.server ??
        switchNetwork(options.network ?? 'mainnet', options.horizonUrl, options.allowHttp === true);
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  private async getFeeStats(): Promise<HorizonFeeStatsLike> {
    return this.cache.getOrFetch<HorizonFeeStatsLike>('horizon:feeStats', async () => {
      try {
        return (await this.server.feeStats()) as unknown as HorizonFeeStatsLike;
      } catch (error) {
        throw mapStellarError(error);
      }
    });
  }

  private computeCongested(stats: HorizonFeeStatsLike): boolean {
    const usage = Number(stats.ledger_capacity_usage);
    if (Number.isFinite(usage)) {
      return usage >= this.congestionThreshold;
    }
    const baseFee = parseOptionalStroops(stats.last_ledger_base_fee) ?? 0n;
    const p90 = parseOptionalStroops(stats.fee_charged?.p90) ?? baseFee;
    return p90 > baseFee * 2n;
  }

  private selectFeePerOp(stats: HorizonFeeStatsLike, tier: FeeTier): bigint {
    const percentile = TIER_PERCENTILE[tier];
    const candidates: unknown[] = [
      stats.fee_charged?.[percentile],
      stats.fee_charged?.mode,
      stats.max_fee?.[percentile],
      stats.max_fee?.mode,
      stats.last_ledger_base_fee,
    ];
    for (const candidate of candidates) {
      const parsed = parseOptionalStroops(candidate);
      if (parsed !== undefined) {
        return parsed;
      }
    }
    throw new StellarKitError(
      StellarErrorCode.RPC_ERROR,
      'Horizon feeStats response did not contain a usable fee percentile.',
    );
  }

  /**
   * Estimates a classic transaction fee in stroops for the requested tier,
   * capped at `maxFeeCapStroops`.
   */
  async estimateClassicFee(params: ClassicFeeEstimateParams): Promise<ClassicFeeEstimate> {
    try {
      const { tier, opCount } = params;
      validateTier(tier);
      if (typeof opCount !== 'number' || !Number.isInteger(opCount) || opCount <= 0) {
        throw invalidInput('opCount must be a positive integer.');
      }
      const stats = await this.getFeeStats();
      const percentile = TIER_PERCENTILE[tier];
      const networkCongested = this.computeCongested(stats);
      const feePerOp = this.selectFeePerOp(stats, tier);
      const uncappedTotal = feePerOp * BigInt(opCount);
      const capped = uncappedTotal > this.maxFeeCapStroops;
      const effectivePerOp = capped ? this.maxFeeCapStroops / BigInt(opCount) : feePerOp;

      return {
        tier,
        opCount,
        feePerOpStroops: effectivePerOp,
        totalFeeStroops: effectivePerOp * BigInt(opCount),
        uncappedTotalFeeStroops: uncappedTotal,
        capped,
        percentile,
        networkCongested,
      };
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /**
   * Combines the classic inclusion fee for a single Soroban operation with a
   * buffered Soroban resource fee, then applies `maxFeeCapStroops`.
   */
  async estimateSorobanTotalFee(
    params: SorobanTotalFeeEstimateParams,
  ): Promise<SorobanTotalFeeEstimate> {
    try {
      const { simulation, tier } = params;
      validateTier(tier);
      const resourceHeadroomBps = validateNonNegativeInteger(
        params.resourceHeadroomBps ?? DEFAULT_RESOURCE_HEADROOM_BPS,
        'resourceHeadroomBps',
      );
      const minResourceFeeStroops = extractMinResourceFee(simulation);

      // Compute the uncapped inclusion fee so the surge cap applies to the
      // combined total rather than capping the inclusion component early.
      const stats = await this.getFeeStats();
      const percentile = TIER_PERCENTILE[tier];
      const networkCongested = this.computeCongested(stats);
      const inclusionFeeStroops = this.selectFeePerOp(stats, tier);
      const headroomStroops =
        (minResourceFeeStroops * BigInt(resourceHeadroomBps) + BPS_DENOMINATOR - 1n) /
        BPS_DENOMINATOR;
      const bufferedResourceFeeStroops = minResourceFeeStroops + headroomStroops;
      const uncappedTotal = inclusionFeeStroops + bufferedResourceFeeStroops;
      const capped = uncappedTotal > this.maxFeeCapStroops;
      const totalFeeStroops = capped ? this.maxFeeCapStroops : uncappedTotal;

      return {
        tier,
        percentile,
        inclusionFeeStroops,
        minResourceFeeStroops,
        resourceHeadroomBps,
        bufferedResourceFeeStroops,
        uncappedTotalFeeStroops: uncappedTotal,
        totalFeeStroops,
        capped,
        networkCongested,
      };
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /**
   * Returns true when Horizon reports high ledger capacity usage (or, as a
   * fallback, when the p90 fee is more than double the base fee).
   */
  async isNetworkCongested(): Promise<boolean> {
    try {
      const stats = await this.getFeeStats();
      return this.computeCongested(stats);
    } catch (error) {
      throw mapStellarError(error);
    }
  }
}
