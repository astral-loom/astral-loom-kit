import { StellarErrorCode, StellarKitError } from '../errors/mapper';

/** Number of decimal places in classic Stellar amounts (1 XLM = 10^7 stroops). */
export const STELLAR_DECIMALS = 7;

/** Maximum signed 64-bit integer stroop value (`922337203685.4775807` XLM). */
export const MAX_INT64_STROOPS = 9_223_372_036_854_775_807n;

/** Minimum signed 64-bit integer stroop value (`-922337203685.4775808` XLM). */
export const MIN_INT64_STROOPS = -9_223_372_036_854_775_808n;

/** Maximum supported decimal precision for Soroban token amounts. */
export const MAX_TOKEN_DECIMALS = 36;

export interface FormatTokenAmountOptions {
  /** Maximum number of fractional digits to include (truncated, never float-rounded). */
  maxFractionDigits?: number;
  /** Whether to strip trailing fractional zeros. Defaults to `true`. */
  trimTrailingZeros?: boolean;
}

const DECIMAL_PATTERN = /^([+-])?(\d+)(?:\.(\d*))?$/;

function assertValidDecimals(decimals: number): void {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > MAX_TOKEN_DECIMALS) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Token decimals must be an integer between 0 and ${MAX_TOKEN_DECIMALS} (received ${String(decimals)}).`,
    );
  }
}

function normalizeDecimalInput(amount: string | number): string {
  if (typeof amount === 'number') {
    if (!Number.isFinite(amount)) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        `Invalid numeric amount: ${String(amount)}.`,
      );
    }
    const asString = String(amount);
    if (asString.includes('e') || asString.includes('E')) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        `Scientific notation is not supported for exact token amounts: "${asString}". Pass a decimal string instead.`,
      );
    }
    return asString;
  }

  if (typeof amount !== 'string') {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Amount must be a decimal string or finite number.`,
    );
  }

  const trimmed = amount.trim();
  if (!trimmed) {
    throw new StellarKitError(StellarErrorCode.TRANSACTION_MALFORMED, 'Amount cannot be empty.');
  }

  if (trimmed.includes('e') || trimmed.includes('E')) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Scientific notation is not supported for exact token amounts: "${trimmed}".`,
    );
  }

  return trimmed;
}

function normalizeBigIntInput(units: bigint | string | number): bigint {
  if (typeof units === 'bigint') {
    return units;
  }
  if (typeof units === 'number') {
    if (!Number.isFinite(units) || !Number.isInteger(units)) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        `Token units must be an integer value (received ${String(units)}).`,
      );
    }
    return BigInt(units);
  }
  if (typeof units === 'string') {
    const trimmed = units.trim();
    if (!/^[+-]?\d+$/.test(trimmed)) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        `Invalid integer unit string: "${units}".`,
      );
    }
    return BigInt(trimmed);
  }
  throw new StellarKitError(
    StellarErrorCode.TRANSACTION_MALFORMED,
    `Token units must be a bigint, integer string, or integer number.`,
  );
}

/**
 * Parses a human-readable decimal token amount into its exact smallest-unit `bigint`
 * representation using arbitrary `0..36` decimal precision.
 *
 * Rejects scientific notation, `NaN`, `Infinity`, and excess fractional digits
 * with a typed `StellarKitError`.
 */
export function parseTokenAmount(amount: string | number, decimals: number): bigint {
  assertValidDecimals(decimals);
  const normalized = normalizeDecimalInput(amount);

  const match = DECIMAL_PATTERN.exec(normalized);
  if (!match) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid decimal amount: "${normalized}".`,
    );
  }

  const sign = match[1] === '-' ? -1n : 1n;
  const wholePart = match[2];
  const fracPart = match[3] ?? '';

  if (fracPart.length > decimals) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Amount "${normalized}" exceeds maximum precision of ${decimals} decimal places.`,
    );
  }

  const paddedFraction = fracPart.padEnd(decimals, '0');
  const combined = BigInt(`${wholePart}${paddedFraction}`);
  return combined === 0n ? 0n : sign * combined;
}

/**
 * Formats an exact smallest-unit `bigint` token balance into a human-readable decimal string.
 * Supports negative values, zero padding, and `0..36` decimals without floating-point loss.
 */
export function formatTokenAmount(
  units: bigint | string | number,
  decimals: number,
  options?: FormatTokenAmountOptions,
): string {
  assertValidDecimals(decimals);
  const value = normalizeBigIntInput(units);
  const trimTrailingZeros = options?.trimTrailingZeros ?? true;

  if (options?.maxFractionDigits !== undefined) {
    if (!Number.isInteger(options.maxFractionDigits) || options.maxFractionDigits < 0) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        `maxFractionDigits must be a non-negative integer (received ${String(options.maxFractionDigits)}).`,
      );
    }
  }

  const isNegative = value < 0n;
  const absValue = isNegative ? -value : value;

  if (decimals === 0) {
    return isNegative ? `-${absValue.toString()}` : absValue.toString();
  }

  const scale = 10n ** BigInt(decimals);
  const whole = absValue / scale;
  let fraction = (absValue % scale).toString().padStart(decimals, '0');

  if (options?.maxFractionDigits !== undefined && options.maxFractionDigits < decimals) {
    fraction = fraction.slice(0, options.maxFractionDigits);
  }

  if (trimTrailingZeros) {
    fraction = fraction.replace(/0+$/, '');
  }

  const signPrefix = isNegative ? '-' : '';
  return fraction.length > 0
    ? `${signPrefix}${whole.toString()}.${fraction}`
    : `${signPrefix}${whole.toString()}`;
}

/**
 * Converts an XLM (or classic 7-decimal Stellar asset) amount into exact stroops (`bigint`).
 * Enforces Stellar's 7-decimal precision and signed int64 bounds (`922337203685.4775807`).
 */
export function xlmToStroops(amount: string | number): bigint {
  const stroops = parseTokenAmount(amount, STELLAR_DECIMALS);
  if (stroops > MAX_INT64_STROOPS || stroops < MIN_INT64_STROOPS) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Amount "${String(amount)}" exceeds Stellar signed int64 stroop bounds.`,
    );
  }
  return stroops;
}

/**
 * Converts exact stroops (`bigint` | integer string | integer number) into an XLM decimal string.
 */
export function stroopsToXlm(
  stroops: bigint | string | number,
  options?: FormatTokenAmountOptions,
): string {
  const value = normalizeBigIntInput(stroops);
  if (value > MAX_INT64_STROOPS || value < MIN_INT64_STROOPS) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Stroop value "${value.toString()}" exceeds Stellar signed int64 bounds.`,
    );
  }
  return formatTokenAmount(value, STELLAR_DECIMALS, options);
}

/**
 * Returns `true` if `amount` is a valid positive classic Stellar amount
 * (`> 0`, `<= 922337203685.4775807`, at most 7 decimal places, no scientific notation).
 */
export function isValidStellarAmount(amount: string | number): boolean {
  try {
    const stroops = xlmToStroops(amount);
    return stroops > 0n;
  } catch {
    return false;
  }
}

/** Alias for `parseTokenAmount`. */
export const parseUnits = parseTokenAmount;

/** Alias for `formatTokenAmount`. */
export const formatUnits = formatTokenAmount;
