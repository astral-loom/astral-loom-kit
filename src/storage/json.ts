import {
  DEFAULT_MAX_NESTING_DEPTH,
  guardJsonNestingDepth,
  isUnsafeKey,
  stripUnsafeKeys,
} from '../security/sanitize';

/**
 * Tag used to represent BigInt values in serialized JSON.
 * Objects with this exact single key are converted back to BigInt on parse.
 */
export const KIT_BIGINT_TAG = '__kitBigInt__';

export interface ParseKitJsonOptions {
  /** Maximum permitted JSON nesting depth. Defaults to `DEFAULT_MAX_NESTING_DEPTH` (32). */
  maxDepth?: number;
}

interface TaggedBigInt {
  [KIT_BIGINT_TAG]: string;
}

function isTaggedBigInt(value: unknown): value is TaggedBigInt {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const keys = Object.keys(value);
  return keys.length === 1 && keys[0] === KIT_BIGINT_TAG;
}

/**
 * Serializes a value to JSON while safely preserving JavaScript `bigint`
 * values (including nested values and large integers) as tagged strings.
 */
export function serializeKitJson(value: unknown, space?: number | string): string {
  return JSON.stringify(
    value,
    (_key, current) =>
      typeof current === 'bigint' ? { [KIT_BIGINT_TAG]: current.toString() } : current,
    space,
  );
}

/**
 * Parses JSON produced by `serializeKitJson` and restores tagged BigInt
 * placeholders back into native `bigint` values while guarding against
 * prototype pollution and excessively nested payloads.
 */
export function parseKitJson<T = unknown>(json: string, options: ParseKitJsonOptions = {}): T {
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_NESTING_DEPTH;
  guardJsonNestingDepth(json, maxDepth);

  const parsed = JSON.parse(json, (key, current: unknown) => {
    if (isUnsafeKey(key)) {
      return undefined;
    }
    if (!isTaggedBigInt(current)) {
      return current;
    }
    const raw = current[KIT_BIGINT_TAG];
    if (typeof raw !== 'string' || !/^-?\d+$/.test(raw)) {
      throw new Error(`Invalid serialized BigInt value: ${String(raw)}`);
    }
    return BigInt(raw);
  }) as T;

  return stripUnsafeKeys(parsed, { maxDepth });
}
