import type { Horizon } from '@stellar/stellar-sdk';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors/mapper';
import type { NetworkName } from '../network/config';
import { formatTokenAmount, xlmToStroops } from '../utils/amounts';
import { assertValidPublicKey } from '../utils/validators';
import { assertValidLimit, isHorizonNotFound, resolveHorizonServer } from './shared';

const POOL_ID_REGEX = /^[0-9a-f]{64}$/i;

export interface PoolReserve {
  /** `native` or `CODE:ISSUER`, as Horizon reports it. */
  asset: string;
  /** Decimal amount with up to 7 fractional digits. */
  amount: string;
}

export interface LiquidityPoolInfo {
  id: string;
  /** Pool fee in basis points (30 = 0.3%). */
  feeBp: number;
  type: string;
  totalTrustlines: string;
  totalShares: string;
  reserves: PoolReserve[];
}

export interface FetchLiquidityPoolOptions {
  poolId: string;
  network: NetworkName;
  horizonUrl?: string;
  server?: Horizon.Server;
}

export interface FetchLiquidityPoolsForAccountOptions {
  publicKey: string;
  network: NetworkName;
  /** Page size (1 to 200, default 20). */
  limit?: number;
  horizonUrl?: string;
  server?: Horizon.Server;
}

export interface CalculatePoolShareValueParams {
  /** The account's pool share balance (decimal string). */
  userShares: string;
  /** The pool's `total_shares` (decimal string). */
  totalShares: string;
  reserves: PoolReserve[];
}

export interface PoolShareValue {
  /** Fraction of the pool owned, as a 7-decimal string (`0.1000000` = 10%). */
  shareOfPool: string;
  /** Underlying reserve amounts owned, rounded down to the stroop. */
  amounts: PoolReserve[];
}

interface RawLiquidityPool {
  id: string;
  fee_bp: number;
  type: string;
  total_trustlines: string;
  total_shares: string;
  reserves: PoolReserve[];
}

function normalizePool(raw: RawLiquidityPool): LiquidityPoolInfo {
  return {
    id: raw.id,
    feeBp: raw.fee_bp,
    type: raw.type,
    totalTrustlines: raw.total_trustlines,
    totalShares: raw.total_shares,
    reserves: raw.reserves.map(({ asset, amount }) => ({ asset, amount })),
  };
}

function assertValidPoolId(value: unknown): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!POOL_ID_REGEX.test(trimmed)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'poolId must be a 64-character hexadecimal liquidity pool ID.',
    );
  }
  return trimmed.toLowerCase();
}

function parseNonNegativeStroops(value: unknown, fieldName: string): bigint {
  let stroops: bigint;
  try {
    if (typeof value !== 'string') {
      throw new Error('not a string');
    }
    stroops = xlmToStroops(value.trim());
  } catch {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${fieldName} must be a decimal amount with at most 7 decimal places.`,
    );
  }
  if (stroops < 0n) {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, `${fieldName} must not be negative.`);
  }
  return stroops;
}

function formatStroops(value: bigint): string {
  return formatTokenAmount(value, 7, { trimTrailingZeros: false });
}

/**
 * Converts an LP share balance into the underlying reserve amounts it represents,
 * using exact `BigInt` stroop arithmetic (`reserve * userShares / totalShares`, rounded down).
 */
export function calculatePoolShareValue(params: CalculatePoolShareValueParams): PoolShareValue {
  const userShares = parseNonNegativeStroops(params.userShares, 'userShares');
  const totalShares = parseNonNegativeStroops(params.totalShares, 'totalShares');
  if (!Array.isArray(params.reserves)) {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'reserves must be an array.');
  }
  const reserves = params.reserves.map((reserve, i) => ({
    asset: reserve.asset,
    stroops: parseNonNegativeStroops(reserve.amount, `reserves[${i}].amount`),
  }));

  if (userShares > totalShares) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'userShares cannot be greater than totalShares.',
    );
  }

  if (userShares === 0n) {
    return {
      shareOfPool: formatStroops(0n),
      amounts: reserves.map(({ asset }) => ({ asset, amount: formatStroops(0n) })),
    };
  }

  return {
    shareOfPool: formatStroops((userShares * 10_000_000n) / totalShares),
    amounts: reserves.map(({ asset, stroops }) => ({
      asset,
      amount: formatStroops((stroops * userShares) / totalShares),
    })),
  };
}

/**
 * Fetches a single AMM liquidity pool by its 64-character hex ID.
 * A Horizon 404 throws `StellarKitError(DOES_NOT_EXIST)`.
 */
export async function fetchLiquidityPool(
  options: FetchLiquidityPoolOptions,
): Promise<LiquidityPoolInfo> {
  const poolId = assertValidPoolId(options.poolId);
  const { network, horizonUrl, server } = options;

  try {
    const horizonServer = resolveHorizonServer(network, server, horizonUrl);
    const raw = (await horizonServer
      .liquidityPools()
      .liquidityPoolId(poolId)
      .call()) as unknown as RawLiquidityPool;
    return normalizePool(raw);
  } catch (error) {
    if (isHorizonNotFound(error)) {
      throw new StellarKitError(
        StellarErrorCode.DOES_NOT_EXIST,
        `Liquidity pool ${poolId} was not found.`,
        error,
      );
    }
    throw mapStellarError(error);
  }
}

/**
 * Lists the AMM liquidity pools an account holds shares in.
 * Returns an empty array when the account has none or does not exist.
 */
export async function fetchLiquidityPoolsForAccount(
  options: FetchLiquidityPoolsForAccountOptions,
): Promise<LiquidityPoolInfo[]> {
  const publicKey = assertValidPublicKey(options.publicKey, 'publicKey');
  const { network, limit = 20, horizonUrl, server } = options;
  assertValidLimit(limit);

  try {
    const horizonServer = resolveHorizonServer(network, server, horizonUrl);
    const response = (await horizonServer
      .liquidityPools()
      .forAccount(publicKey)
      .limit(limit)
      .call()) as unknown as { records?: RawLiquidityPool[] };
    return (response.records ?? []).map(normalizePool);
  } catch (error) {
    if (isHorizonNotFound(error)) {
      return [];
    }
    throw mapStellarError(error);
  }
}
