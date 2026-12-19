import { describe, it, expect } from 'vitest';
import { KIT_BIGINT_TAG, parseKitJson, serializeKitJson } from './json';

describe('BigInt-safe JSON helpers', () => {
  it('round-trips top-level BigInt values including negative and zero', () => {
    expect(parseKitJson<bigint>(serializeKitJson(0n))).toBe(0n);
    expect(parseKitJson<bigint>(serializeKitJson(-42n))).toBe(-42n);
    expect(parseKitJson<bigint>(serializeKitJson(2n ** 256n))).toBe(2n ** 256n);
  });

  it('round-trips BigInt values nested in objects and arrays', () => {
    const input = {
      balance: 9_007_199_254_740_993n,
      nested: {
        amounts: [1n, -2n, { huge: 123_456_789_012_345_678_901_234_567_890n }],
      },
      label: 'vault',
      active: true,
      empty: null,
    };

    const json = serializeKitJson(input);
    expect(json).toContain(KIT_BIGINT_TAG);
    expect(parseKitJson(json)).toEqual(input);
  });

  it('preserves regular JSON values and numbers without changing resolution', () => {
    const input = { count: 42, ratio: 1.5, text: 'hello', list: [1, 'two', false, null] };
    const json = serializeKitJson(input);
    expect(json).toBe(JSON.stringify(input));
    expect(parseKitJson(json)).toEqual(input);
  });

  it('supports pretty-printing via the space argument', () => {
    const json = serializeKitJson({ amount: 10n }, 2);
    expect(json).toContain('\n');
    expect(parseKitJson<{ amount: bigint }>(json).amount).toBe(10n);
  });

  it('matches JSON.stringify behavior for undefined object properties', () => {
    const json = serializeKitJson({ keep: 1n, drop: undefined, fn: () => undefined });
    expect(parseKitJson(json)).toEqual({ keep: 1n });
  });

  it('throws on malformed tagged BigInt payloads', () => {
    expect(() => parseKitJson(`{"value":{"${KIT_BIGINT_TAG}":"not-a-number"}}`)).toThrow(
      'Invalid serialized BigInt value',
    );
    expect(() => parseKitJson(`{"value":{"${KIT_BIGINT_TAG}":12}}`)).toThrow(
      'Invalid serialized BigInt value',
    );
    expect(() => parseKitJson(`{"value":{"${KIT_BIGINT_TAG}":null}}`)).toThrow(
      'Invalid serialized BigInt value',
    );
  });

  it('does not convert objects that only partially match the BigInt tag shape', () => {
    const json = `{"value":{"${KIT_BIGINT_TAG}":"123","extra":true}}`;
    expect(parseKitJson(json)).toEqual({ value: { [KIT_BIGINT_TAG]: '123', extra: true } });
  });

  it('throws SyntaxError for invalid JSON input', () => {
    expect(() => parseKitJson('{not json')).toThrow(SyntaxError);
  });

  it('throws on circular structures like JSON.stringify', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => serializeKitJson(circular)).toThrow(TypeError);
  });
});
