import { describe, it, expect } from 'vitest';
import { StrKey, xdr } from '@stellar/stellar-sdk';
import { jsToScVal, scValToJs, ScValTypeHint } from './helpers';
import { StellarErrorCode, StellarKitError } from '../errors';


function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
/**
 * Fixed default seed for deterministic, 100% reproducible fuzzing.
 * Override with `FUZZ_SEED=<number>` when investigating a specific seed.
 */
const FUZZ_SEED = Number(process.env.FUZZ_SEED ?? 0x139f0225);
const CASES_PER_TYPE = 500;

/**
 * Zero-dependency deterministic 32-bit PRNG (Mulberry32).
 */
class SeededRng {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** Returns an unsigned 32-bit integer in [0, 2^32 - 1]. */
  nextU32(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  }

  /** Returns a float in [0, 1). */
  nextFloat(): number {
    return this.nextU32() / 0x100000000;
  }

  /** Returns an integer in [min, max] inclusive (safe integer range). */
  nextInt(min: number, max: number): number {
    return min + Math.floor(this.nextFloat() * (max - min + 1));
  }

  nextBool(): boolean {
    return (this.nextU32() & 1) === 1;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Cannot pick from an empty collection');
    const index = this.nextInt(0, items.length - 1);
    if (!(index in items)) throw new Error('Random selection was out of bounds');
    return items[index] as T;
  }

  /** Returns an unsigned BigInt with exact `bits` bit-width in [0, 2^bits - 1]. */
  nextUnsignedBigInt(bits: number): bigint {
    let result = 0n;
    let remaining = bits;
    while (remaining >= 32) {
      result = (result << 32n) | BigInt(this.nextU32());
      remaining -= 32;
    }
    if (remaining > 0) {
      const mask = (1 << remaining) - 1;
      result = (result << BigInt(remaining)) | BigInt(this.nextU32() & mask);
    }
    return result;
  }

  /** Returns a signed BigInt in [-2^(bits-1), 2^(bits-1) - 1]. */
  nextSignedBigInt(bits: number): bigint {
    const unsigned = this.nextUnsignedBigInt(bits);
    const signBit = 1n << BigInt(bits - 1);
    return unsigned >= signBit ? unsigned - (1n << BigInt(bits)) : unsigned;
  }

  /** Returns a Uint8Array of length `exactLen` (or random length in [0, maxLen]). */
  nextBytes(maxLen: number, exactLen?: number): Uint8Array {
    const len = exactLen ?? this.nextInt(0, maxLen);
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      out[i] = this.nextU32() & 0xff;
    }
    return out;
  }

  /**
   * Generates a valid arbitrary UTF-8 string (BMP + astral planes, excluding
   * lone UTF-16 surrogates 0xD800..0xDFFF which are invalid UTF-8).
   */
  nextUnicodeString(maxCodePoints = 64): string {
    const len = this.nextInt(0, maxCodePoints);
    const codePoints: number[] = [];
    for (let i = 0; i < len; i++) {
      const bucket = this.nextInt(0, 4);
      if (bucket === 0) {
        // Printable ASCII + control chars (including \0, \n, \t)
        codePoints.push(this.nextInt(0, 0x7f));
      } else if (bucket === 1) {
        // Latin-1 / accented characters
        codePoints.push(this.nextInt(0x80, 0x024f));
      } else if (bucket === 2) {
        // BMP multilingual (CJK, Cyrillic, Arabic, symbols) before surrogates
        codePoints.push(this.nextInt(0x0400, 0xd7ff));
      } else if (bucket === 3) {
        // BMP after surrogates
        codePoints.push(this.nextInt(0xe000, 0xffff));
      } else {
        // Astral plane (emojis, math symbols, etc.)
        codePoints.push(this.nextInt(0x10000, 0x10ffff));
      }
    }
    return String.fromCodePoint(...codePoints);
  }

  /** Generates a valid Soroban symbol string ([a-zA-Z0-9_], length 0..32). */
  nextSymbolString(maxLen = 32): string {
    const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_';
    const len = this.nextInt(0, maxLen);
    let out = '';
    for (let i = 0; i < len; i++) {
      out += alphabet[this.nextInt(0, alphabet.length - 1)];
    }
    return out;
  }

  nextEd25519Address(): string {
    return StrKey.encodeEd25519PublicKey(Buffer.from(this.nextBytes(32, 32)));
  }

  nextContractAddress(): string {
    return StrKey.encodeContract(Buffer.from(this.nextBytes(32, 32)));
  }

  /**
   * Generates a nested JS value compatible with unhinted `jsToScVal` round-tripping
   * (uses `bigint` for integers since `scValToJs` decodes unhinted ints as `bigint`).
   */
  nextNestedValue(depth = 0): unknown {
    if (depth >= 3) {
      const leafKind = this.nextInt(0, 3);
      if (leafKind === 0) return this.nextSignedBigInt(64);
      if (leafKind === 1) return this.nextUnicodeString(24);
      if (leafKind === 2) return this.nextBool();
      return this.nextBytes(16);
    }

    const kind = this.nextInt(0, 5);
    if (kind === 0) return this.nextSignedBigInt(64);
    if (kind === 1) return this.nextUnicodeString(24);
    if (kind === 2) return this.nextBool();
    if (kind === 3) return this.nextBytes(16);
    if (kind === 4) {
      const arrLen = this.nextInt(0, 5);
      const arr: unknown[] = [];
      for (let i = 0; i < arrLen; i++) {
        arr.push(this.nextNestedValue(depth + 1));
      }
      return arr;
    }

    const mapLen = this.nextInt(0, 5);
    const obj: Record<string, unknown> = {};
    for (let i = 0; i < mapLen; i++) {
      const key = `k_${this.nextSymbolString(12)}`;
      obj[key] = this.nextNestedValue(depth + 1);
    }
    return obj;
  }
}

function assertThrowsStellarKitError(fn: () => unknown, context: string): void {
  let caught: unknown;
  try {
    fn();
  } catch (err) {
    caught = err;
  }
  expect(caught, `Expected StellarKitError for ${context} (seed=${FUZZ_SEED})`).toBeInstanceOf(
    StellarKitError,
  );
  const kitErr = caught as StellarKitError;
  expect(Object.values(StellarErrorCode)).toContain(kitErr.code);
}

describe(`ScVal Round-Trip Property Fuzz Tests (seed=${FUZZ_SEED})`, () => {
  it('round-trips i32 boundaries and 500+ randomized cases', () => {
    const rng = new SeededRng(FUZZ_SEED ^ 0x1);
    const I32_MIN = -2147483648;
    const I32_MAX = 2147483647;
    const boundaries = [0, 1, -1, I32_MIN, I32_MAX, I32_MIN + 1, I32_MAX - 1];

    for (const val of boundaries) {
      const scVal = jsToScVal(val, 'i32');
      expect(scVal.type).toBe('scvI32');
      expect(scValToJs(scVal)).toBe(val);
    }

    for (let i = 0; i < CASES_PER_TYPE; i++) {
      const val = rng.nextInt(I32_MIN, I32_MAX);
      expect(scValToJs(jsToScVal(val, 'i32'))).toBe(val);
    }
  });

  it('round-trips u32 boundaries and 500+ randomized cases', () => {
    const rng = new SeededRng(FUZZ_SEED ^ 0x2);
    const U32_MAX = 4294967295;
    const boundaries = [0, 1, 2, U32_MAX - 1, U32_MAX];

    for (const val of boundaries) {
      const scVal = jsToScVal(val, 'u32');
      expect(scVal.type).toBe('scvU32');
      expect(scValToJs(scVal)).toBe(val);
    }

    for (let i = 0; i < CASES_PER_TYPE; i++) {
      const val = rng.nextU32();
      expect(scValToJs(jsToScVal(val, 'u32'))).toBe(val);
    }
  });

  it('round-trips i64 and u64 boundaries and 500+ randomized cases each', () => {
    const rng = new SeededRng(FUZZ_SEED ^ 0x3);
    const I64_MIN = -(1n << 63n);
    const I64_MAX = (1n << 63n) - 1n;
    const U64_MAX = (1n << 64n) - 1n;

    for (const val of [0n, 1n, -1n, I64_MIN, I64_MAX, I64_MIN + 1n, I64_MAX - 1n]) {
      const scVal = jsToScVal(val, 'i64');
      expect(scVal.type).toBe('scvI64');
      expect(scValToJs(scVal)).toBe(val);
    }
    for (let i = 0; i < CASES_PER_TYPE; i++) {
      const val = rng.nextSignedBigInt(64);
      expect(scValToJs(jsToScVal(val, 'i64'))).toBe(val);
    }

    for (const val of [0n, 1n, U64_MAX - 1n, U64_MAX]) {
      const scVal = jsToScVal(val, 'u64');
      expect(scVal.type).toBe('scvU64');
      expect(scValToJs(scVal)).toBe(val);
    }
    for (let i = 0; i < CASES_PER_TYPE; i++) {
      const val = rng.nextUnsignedBigInt(64);
      expect(scValToJs(jsToScVal(val, 'u64'))).toBe(val);
    }
  });

  it('round-trips i128 and u128 boundaries and 500+ randomized cases each', () => {
    const rng = new SeededRng(FUZZ_SEED ^ 0x4);
    const I128_MIN = -(1n << 127n);
    const I128_MAX = (1n << 127n) - 1n;
    const U128_MAX = (1n << 128n) - 1n;

    for (const val of [0n, 1n, -1n, I128_MIN, I128_MAX, I128_MIN + 1n, I128_MAX - 1n]) {
      const scVal = jsToScVal(val, 'i128');
      expect(scVal.type).toBe('scvI128');
      expect(scValToJs(scVal)).toBe(val);
    }
    for (let i = 0; i < CASES_PER_TYPE; i++) {
      const val = rng.nextSignedBigInt(128);
      expect(scValToJs(jsToScVal(val, 'i128'))).toBe(val);
    }

    for (const val of [0n, 1n, U128_MAX - 1n, U128_MAX]) {
      const scVal = jsToScVal(val, 'u128');
      expect(scVal.type).toBe('scvU128');
      expect(scValToJs(scVal)).toBe(val);
    }
    for (let i = 0; i < CASES_PER_TYPE; i++) {
      const val = rng.nextUnsignedBigInt(128);
      expect(scValToJs(jsToScVal(val, 'u128'))).toBe(val);
    }
  });

  it('round-trips i256 and u256 boundaries and 500+ randomized cases each', () => {
    const rng = new SeededRng(FUZZ_SEED ^ 0x5);
    const I256_MIN = -(1n << 255n);
    const I256_MAX = (1n << 255n) - 1n;
    const U256_MAX = (1n << 256n) - 1n;

    for (const val of [0n, 1n, -1n, I256_MIN, I256_MAX, I256_MIN + 1n, I256_MAX - 1n]) {
      const scVal = jsToScVal(val, 'i256');
      expect(scVal.type).toBe('scvI256');
      expect(scValToJs(scVal)).toBe(val);
    }
    for (let i = 0; i < CASES_PER_TYPE; i++) {
      const val = rng.nextSignedBigInt(256);
      expect(scValToJs(jsToScVal(val, 'i256'))).toBe(val);
    }

    for (const val of [0n, 1n, U256_MAX - 1n, U256_MAX]) {
      const scVal = jsToScVal(val, 'u256');
      expect(scVal.type).toBe('scvU256');
      expect(scValToJs(scVal)).toBe(val);
    }
    for (let i = 0; i < CASES_PER_TYPE; i++) {
      const val = rng.nextUnsignedBigInt(256);
      expect(scValToJs(jsToScVal(val, 'u256'))).toBe(val);
    }
  });

  it('round-trips arbitrary UTF-8 strings and Soroban symbols (500+ cases each)', () => {
    const rng = new SeededRng(FUZZ_SEED ^ 0x6);
    const edgeStrings = ['', ' ', '\0', '\n\r\t', '🚀', 'éñ中文', '👨‍👩‍👧‍👦', 'a'.repeat(512)];

    for (const s of edgeStrings) {
      const scVal = jsToScVal(s, 'string');
      expect(scVal.type).toBe('scvString');
      expect(scValToJs(scVal)).toBe(s);
    }
    for (let i = 0; i < CASES_PER_TYPE; i++) {
      const s = rng.nextUnicodeString(64);
      expect(scValToJs(jsToScVal(s, 'string'))).toBe(s);
    }

    for (const sym of ['', 'a', 'transfer', 'balance_of_0']) {
      const scVal = jsToScVal(sym, 'symbol');
      expect(scVal.type).toBe('scvSymbol');
      expect(scValToJs(scVal)).toBe(sym);
    }
    for (let i = 0; i < CASES_PER_TYPE; i++) {
      const sym = rng.nextSymbolString(32);
      expect(scValToJs(jsToScVal(sym, 'symbol'))).toBe(sym);
    }
  });

  it('round-trips booleans, byte arrays (including empty buffers), and void', () => {
    const rng = new SeededRng(FUZZ_SEED ^ 0x7);

    for (let i = 0; i < CASES_PER_TYPE; i++) {
      const b = rng.nextBool();
      const scVal = jsToScVal(b, 'bool');
      expect(scVal.type).toBe('scvBool');
      expect(scValToJs(scVal)).toBe(b);
    }

    // Empty Buffer & empty Uint8Array
    for (const empty of [Buffer.alloc(0), new Uint8Array(0)]) {
      const scVal = jsToScVal(empty, 'bytes');
      expect(scVal.type).toBe('scvBytes');
      expect(Uint8Array.from(scValToJs<Uint8Array>(scVal))).toEqual(new Uint8Array(0));
    }

    for (let i = 0; i < CASES_PER_TYPE; i++) {
      const bytes = rng.nextBytes(128);
      const scVal = jsToScVal(bytes, 'bytes');
      expect(scVal.type).toBe('scvBytes');
      expect(Uint8Array.from(scValToJs<Uint8Array>(scVal))).toEqual(bytes);
    }

    expect(scValToJs(jsToScVal(undefined, 'void'))).toBeNull();
    expect(scValToJs(jsToScVal(null, 'void'))).toBeNull();
  });

  it('round-trips valid generated G... and C... StrKeys (500+ cases)', () => {
    const rng = new SeededRng(FUZZ_SEED ^ 0x8);

    for (let i = 0; i < CASES_PER_TYPE; i++) {
      const addr = i % 2 === 0 ? rng.nextEd25519Address() : rng.nextContractAddress();
      const scVal = jsToScVal(addr, 'address');
      expect(scVal.type).toBe('scvAddress');
      expect(scValToJs(scVal)).toBe(addr);
    }
  });

  it('round-trips nested arrays and maps (500+ randomized cases)', () => {
    const rng = new SeededRng(FUZZ_SEED ^ 0x9);

    for (let i = 0; i < CASES_PER_TYPE; i++) {
      const nested = rng.nextNestedValue(0);
      const scVal = jsToScVal(nested);
      expect(scValToJs(scVal)).toEqual(nested);
    }
  });

  it('always throws StellarKitError cleanly on out-of-range integers and invalid inputs', () => {
    const rng = new SeededRng(FUZZ_SEED ^ 0xa);

    const outOfRangeCases: Array<[ScValTypeHint, () => unknown]> = [
      [
        'i32',
        () =>
          rng.nextBool() ? -2147483649 - rng.nextInt(0, 10000) : 2147483648 + rng.nextInt(0, 10000),
      ],
      [
        'u32',
        () => (rng.nextBool() ? -1 - rng.nextInt(0, 10000) : 4294967296 + rng.nextInt(0, 10000)),
      ],
      [
        'i64',
        () =>
          rng.nextBool()
            ? -(1n << 63n) - 1n - rng.nextUnsignedBigInt(16)
            : (1n << 63n) + rng.nextUnsignedBigInt(16),
      ],
      [
        'u64',
        () =>
          rng.nextBool()
            ? -1n - rng.nextUnsignedBigInt(16)
            : (1n << 64n) + rng.nextUnsignedBigInt(16),
      ],
      [
        'i128',
        () =>
          rng.nextBool()
            ? -(1n << 127n) - 1n - rng.nextUnsignedBigInt(16)
            : (1n << 127n) + rng.nextUnsignedBigInt(16),
      ],
      [
        'u128',
        () =>
          rng.nextBool()
            ? -1n - rng.nextUnsignedBigInt(16)
            : (1n << 128n) + rng.nextUnsignedBigInt(16),
      ],
      [
        'i256',
        () =>
          rng.nextBool()
            ? -(1n << 255n) - 1n - rng.nextUnsignedBigInt(16)
            : (1n << 255n) + rng.nextUnsignedBigInt(16),
      ],
      [
        'u256',
        () =>
          rng.nextBool()
            ? -1n - rng.nextUnsignedBigInt(16)
            : (1n << 256n) + rng.nextUnsignedBigInt(16),
      ],
    ];

    for (const [hint, genInvalid] of outOfRangeCases) {
      for (let i = 0; i < 100; i++) {
        const badVal = genInvalid();
        assertThrowsStellarKitError(
          () => jsToScVal(badVal, hint),
          `${hint} out-of-range ${String(badVal)}`,
        );
      }
    }

    // Non-integer numbers for integer hints
    for (const hint of ['i32', 'u32', 'i64', 'u64', 'i128', 'u128', 'i256', 'u256'] as const) {
      for (const badVal of [1.5, -0.1, Number.NaN, Number.POSITIVE_INFINITY, 'not-a-number']) {
        assertThrowsStellarKitError(
          () => jsToScVal(badVal, hint),
          `${hint} non-int ${String(badVal)}`,
        );
      }
    }

    // Invalid addresses
    for (let i = 0; i < 100; i++) {
      const badAddr = rng.pick([
        '',
        'G_INVALID',
        'C_INVALID',
        rng.nextUnicodeString(20),
        rng.nextInt(-100, 100),
        null,
        undefined,
        {},
      ]);
      assertThrowsStellarKitError(
        () => jsToScVal(badAddr, 'address'),
        `invalid address ${String(badAddr)}`,
      );
    }

    // Invalid ScVal passed to scValToJs
    assertThrowsStellarKitError(() => scValToJs(null as unknown as xdr.ScVal), 'scValToJs(null)');
  });
});
