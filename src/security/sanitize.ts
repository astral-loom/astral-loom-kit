import { StellarErrorCode, StellarKitError } from '../errors';

/** Default maximum nesting depth permitted when decoding or sanitizing untrusted payloads. */
export const DEFAULT_MAX_NESTING_DEPTH = 32;

/** Object property names that can trigger prototype pollution if assigned unsafely. */
export const UNSAFE_KEYS: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);

export interface SanitizeOptions {
  /** Maximum permitted nesting depth. Defaults to `DEFAULT_MAX_NESTING_DEPTH` (32). */
  maxDepth?: number;
}

/**
 * Returns `true` when `key` is a prototype-pollution vector (`__proto__`,
 * `constructor`, or `prototype`).
 */
export function isUnsafeKey(key: string): boolean {
  return UNSAFE_KEYS.has(key);
}

/**
 * Safely assigns `key` onto `target` using `Object.defineProperty`, silently
 * rejecting prototype-pollution keys (`__proto__`, `constructor`, `prototype`).
 *
 * Returns `true` when the property was assigned and `false` when skipped.
 */
export function safeAssignKey<T extends Record<string, unknown>>(
  target: T,
  key: string,
  value: unknown,
): boolean {
  if (isUnsafeKey(key)) {
    return false;
  }
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
  return true;
}

/**
 * Ensures `depth` does not exceed `maxDepth` (default `32`). Throws a controlled
 * `StellarKitError(TRANSACTION_MALFORMED)` instead of allowing unbounded recursion.
 */
export function guardNestingDepth(
  depth: number,
  maxDepth: number = DEFAULT_MAX_NESTING_DEPTH,
  context = 'Payload',
): void {
  if (!Number.isInteger(maxDepth) || maxDepth < 0) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid maxDepth (${String(maxDepth)}): expected a non-negative integer.`,
    );
  }
  if (depth > maxDepth) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `${context} exceeds maximum allowed nesting depth of ${maxDepth}.`,
    );
  }
}

/**
 * Performs a linear, non-recursive scan of a JSON string to reject excessively
 * nested payloads before invoking `JSON.parse`, preventing stack overflows.
 */
export function guardJsonNestingDepth(
  json: string,
  maxDepth: number = DEFAULT_MAX_NESTING_DEPTH,
): void {
  guardNestingDepth(0, maxDepth, 'JSON payload');

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < json.length; i++) {
    const ch = json[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      depth += 1;
      guardNestingDepth(depth, maxDepth, 'JSON payload');
    } else if (ch === '}' || ch === ']') {
      if (depth > 0) {
        depth -= 1;
      }
    }
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function stripUnsafeKeysInternal(
  value: unknown,
  depth: number,
  maxDepth: number,
  ancestors: WeakSet<object>,
): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (ancestors.has(value)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'Circular reference detected while sanitizing payload.',
    );
  }

  if (Array.isArray(value)) {
    guardNestingDepth(depth + 1, maxDepth, 'Payload');
    ancestors.add(value);
    try {
      return value.map((item) => stripUnsafeKeysInternal(item, depth + 1, maxDepth, ancestors));
    } finally {
      ancestors.delete(value);
    }
  }

  if (value instanceof Map) {
    guardNestingDepth(depth + 1, maxDepth, 'Payload');
    ancestors.add(value);
    try {
      const sanitized = new Map<unknown, unknown>();
      for (const [entryKey, entryVal] of value.entries()) {
        if (typeof entryKey === 'string' && isUnsafeKey(entryKey)) {
          continue;
        }
        sanitized.set(
          stripUnsafeKeysInternal(entryKey, depth + 1, maxDepth, ancestors),
          stripUnsafeKeysInternal(entryVal, depth + 1, maxDepth, ancestors),
        );
      }
      return sanitized;
    } finally {
      ancestors.delete(value);
    }
  }

  if (value instanceof Set) {
    guardNestingDepth(depth + 1, maxDepth, 'Payload');
    ancestors.add(value);
    try {
      const sanitized = new Set<unknown>();
      for (const item of value.values()) {
        sanitized.add(stripUnsafeKeysInternal(item, depth + 1, maxDepth, ancestors));
      }
      return sanitized;
    } finally {
      ancestors.delete(value);
    }
  }

  if (!isPlainObject(value)) {
    return value;
  }

  guardNestingDepth(depth + 1, maxDepth, 'Payload');
  ancestors.add(value);
  try {
    const clean: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      if (isUnsafeKey(key)) {
        continue;
      }
      const child = stripUnsafeKeysInternal(value[key], depth + 1, maxDepth, ancestors);
      safeAssignKey(clean, key, child);
    }
    return clean;
  } finally {
    ancestors.delete(value);
  }
}

/**
 * Recursively clones plain objects, arrays, Maps, and Sets while removing
 * prototype-pollution keys (`__proto__`, `constructor`, `prototype`) and
 * enforcing a maximum nesting depth.
 */
export function stripUnsafeKeys<T>(value: T, options: SanitizeOptions = {}): T {
  const maxDepth = options.maxDepth ?? DEFAULT_MAX_NESTING_DEPTH;
  guardNestingDepth(0, maxDepth, 'Payload');
  return stripUnsafeKeysInternal(value, 0, maxDepth, new WeakSet<object>()) as T;
}
