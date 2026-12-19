import { describe, it, expect } from 'vitest';
import { mapStellarError, StellarErrorCode, StellarKitError } from './mapper';


function getTestItem<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`Expected test item at index ${index}`);
  return item;
}
const FUZZ_SEED = Number(process.env.FUZZ_SEED ?? 0x140e4404);
const CASES_PER_CATEGORY = 150;
const VALID_CODES = new Set<string>(Object.values(StellarErrorCode));

class SeededRng {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  nextU32(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  }

  nextInt(min: number, max: number): number {
    return min + Math.floor((this.nextU32() / 0x100000000) * (max - min + 1));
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

  nextString(maxLen = 32): string {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789 _-:!@#🚀é\n\t';
    const len = this.nextInt(0, maxLen);
    let out = '';
    for (let i = 0; i < len; i++) {
      out += chars[this.nextInt(0, chars.length - 1)];
    }
    return out;
  }
}

function assertValidMappedError(input: unknown, label: string): void {
  let result: StellarKitError | undefined;
  let threw = false;
  try {
    result = mapStellarError(input);
  } catch {
    threw = true;
  }

  expect(threw, `mapStellarError threw for ${label} (seed=${FUZZ_SEED})`).toBe(false);
  expect(result).toBeInstanceOf(Error);
  expect(result).toBeInstanceOf(StellarKitError);
  expect(VALID_CODES.has(result!.code), `Invalid code for ${label}`).toBe(true);
  expect(typeof result!.message).toBe('string');
  expect(result!.message.trim().length, `Empty message for ${label}`).toBeGreaterThan(0);
}

describe(`mapStellarError Adversarial Property Fuzz Tests (seed=${FUZZ_SEED})`, () => {
  it('never throws on primitives, Symbols, BigInts, functions, and arrays', () => {
    const rng = new SeededRng(FUZZ_SEED ^ 0x1);
    const fixed: unknown[] = [
      null,
      undefined,
      true,
      false,
      0,
      -0,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      '',
      '   ',
      '\n\t',
      Symbol(),
      Symbol('stellar'),
      Symbol.for('global'),
      0n,
      -1n,
      1n << 256n,
      () => 'fn',
      [],
      [null, undefined, Symbol('x')],
    ];

    for (let i = 0; i < fixed.length; i++) {
      assertValidMappedError(fixed[i], `fixed[${i}]`);
    }

    for (let i = 0; i < CASES_PER_CATEGORY; i++) {
      const kind = rng.nextInt(0, 4);
      const val =
        kind === 0
          ? rng.nextString(48)
          : kind === 1
            ? Symbol(rng.nextString(10))
            : kind === 2
              ? BigInt(rng.nextInt(-100000, 100000)) * (1n << BigInt(rng.nextInt(0, 128)))
              : kind === 3
                ? rng.nextInt(-1e9, 1e9) / (rng.nextBool() ? 1 : 3)
                : [rng.nextString(8), rng.nextInt(0, 10)];
      assertValidMappedError(val, `primitive#${i}`);
    }
  });

  it('never throws on Object.create(null) and circular objects', () => {
    const rng = new SeededRng(FUZZ_SEED ^ 0x2);

    for (let i = 0; i < CASES_PER_CATEGORY; i++) {
      const nullProto = Object.create(null) as Record<string, unknown>;
      if (rng.nextBool()) nullProto.message = rng.pick([rng.nextString(20), '', '   ', 42, null]);
      if (rng.nextBool()) nullProto.error = rng.pick([rng.nextString(20), Symbol('e'), {}]);
      if (rng.nextBool()) nullProto.self = nullProto;
      assertValidMappedError(nullProto, `nullProto#${i}`);

      const circular: Record<string, unknown> = {};
      circular.self = circular;
      circular.response = circular;
      circular.simulation = circular;
      circular.result = circular;
      circular.data = circular;
      circular.extras = circular;
      if (rng.nextBool()) circular.message = rng.nextString(16);
      assertValidMappedError(circular, `circular#${i}`);
    }
  });

  it('never throws on throwing getters and adversarial Proxy traps', () => {
    const rng = new SeededRng(FUZZ_SEED ^ 0x3);
    const props = [
      'message',
      'error',
      'restorePreamble',
      'simulation',
      'result',
      'response',
      'getResultCodes',
      'latestLedger',
    ] as const;

    for (let i = 0; i < CASES_PER_CATEGORY; i++) {
      const targetProp = rng.pick(props);
      const getterBomb: Record<string, unknown> = {};
      Object.defineProperty(getterBomb, targetProp, {
        enumerable: true,
        get() {
          throw new Error(`Exploding getter on ${targetProp}`);
        },
      });
      assertValidMappedError(getterBomb, `throwingGetter(${targetProp})#${i}`);

      const trapKind = rng.nextInt(0, 2);
      const proxyBomb = new Proxy(
        {},
        {
          get() {
            if (trapKind === 0) throw new Error('Proxy get trap boom');
            return undefined;
          },
          has() {
            if (trapKind === 1) throw new Error('Proxy has trap boom');
            return false;
          },
          getPrototypeOf() {
            if (trapKind === 2) throw new TypeError('Proxy getPrototypeOf trap boom');
            return Object.prototype;
          },
        },
      );
      assertValidMappedError(proxyBomb, `proxyBomb#${i}`);
    }
  });

  it('never throws on Error subclasses with non-string message or throwing getResultCodes()', () => {
    const rng = new SeededRng(FUZZ_SEED ^ 0x4);

    class WeirdError extends Error {
      constructor(weirdMsg: unknown) {
        super('base');
        Object.defineProperty(this, 'message', {
          value: weirdMsg,
          configurable: true,
        });
      }
    }

    const weirdValues: unknown[] = [
      123,
      null,
      undefined,
      Symbol('msg'),
      99n,
      { a: 1 },
      ['x'],
      '   ',
    ];
    for (let i = 0; i < CASES_PER_CATEGORY; i++) {
      const msgVal = rng.pick(weirdValues);
      const err = new WeirdError(msgVal);
      if (rng.nextBool()) {
        (err as unknown as Record<string, unknown>).getResultCodes = () => {
          if (rng.nextBool()) throw new Error('getResultCodes exploded');
          return {
            transaction: 'tx_bad_seq',
            operations: rng.pick([['op_underfunded'], 123, null]),
          };
        };
      }
      assertValidMappedError(err, `WeirdError#${i}`);
    }
  });

  it('never throws on truncated or malformed Horizon and Soroban payloads', () => {
    const rng = new SeededRng(FUZZ_SEED ^ 0x5);
    const txCodes = [
      undefined,
      null,
      123,
      'tx_bad_seq',
      'tx_bad_auth',
      'tx_insufficient_balance',
      'tx_insufficient_fee',
      'tx_too_late',
      'tx_no_source_account',
      'tx_unknown',
    ];
    const opVariants = [
      undefined,
      null,
      'not-an-array',
      42,
      {},
      ['op_underfunded'],
      ['op_no_trust'],
    ];

    for (let i = 0; i < CASES_PER_CATEGORY; i++) {
      const payload = rng.nextBool()
        ? {
            response: rng.pick([
              null,
              undefined,
              'bad',
              {
                data: rng.pick([
                  null,
                  undefined,
                  { status: 400, title: 'Transaction Malformed' },
                  { detail: rng.pick(['', '   ', null, 123, 'Bad request']) },
                  {
                    extras: {
                      result_codes: rng.pick([
                        null,
                        'bad',
                        { transaction: rng.pick(txCodes), operations: rng.pick(opVariants) },
                      ]),
                    },
                  },
                ]),
              },
            ]),
          }
        : {
            latestLedger: rng.pick([undefined, null, 100]),
            restorePreamble: rng.pick([undefined, null, false, {}]),
            simulation: rng.pick([undefined, null, { error: rng.pick([null, 123, 'HostError']) }]),
            result: rng.pick([undefined, null, { error: rng.pick([null, {}, 'budget exceeded']) }]),
            error: rng.pick([undefined, null, 0, Symbol('err'), 'HostError: Error(Contract, #1)']),
          };

      assertValidMappedError(payload, `truncatedPayload#${i}`);
    }
  });
});
