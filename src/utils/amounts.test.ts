import { describe, it, expect } from 'vitest';
import {
  MAX_INT64_STROOPS,
  MIN_INT64_STROOPS,
  formatTokenAmount,
  formatUnits,
  isValidStellarAmount,
  parseTokenAmount,
  parseUnits,
  stroopsToXlm,
  xlmToStroops,
} from './amounts';
import { StellarErrorCode, StellarKitError } from '../errors/mapper';

describe('BigInt-safe stroop and token unit utilities', () => {
  it('round-trips exact XLM <-> stroop values without floating-point drift', () => {
    expect(xlmToStroops('0.0000001')).toBe(1n);
    expect(stroopsToXlm(1n)).toBe('0.0000001');

    expect(xlmToStroops('1000000.1234567')).toBe(10_000_001_234_567n);
    expect(stroopsToXlm(10_000_001_234_567n)).toBe('1000000.1234567');

    // Classic float trap: 0.1 + 0.2
    expect(xlmToStroops('0.1') + xlmToStroops('0.2')).toBe(xlmToStroops('0.3'));
    expect(stroopsToXlm(xlmToStroops('0.1') + xlmToStroops('0.2'))).toBe('0.3');

    expect(xlmToStroops('0')).toBe(0n);
    expect(xlmToStroops('0.0000000')).toBe(0n);
    expect(stroopsToXlm(0n)).toBe('0');
  });

  it('handles negative values, zero padding, and formatting options', () => {
    expect(xlmToStroops('-12.5')).toBe(-125_000_000n);
    expect(stroopsToXlm(-125_000_000n)).toBe('-12.5');
    expect(stroopsToXlm(-1n)).toBe('-0.0000001');

    expect(stroopsToXlm(10_000_000n, { trimTrailingZeros: false })).toBe('1.0000000');
    expect(stroopsToXlm(12_345_678n, { maxFractionDigits: 2 })).toBe('1.23');
    expect(stroopsToXlm(10_000_000n, { maxFractionDigits: 2, trimTrailingZeros: false })).toBe(
      '1.00',
    );
    expect(stroopsToXlm(12_345_678n, { maxFractionDigits: 0 })).toBe('1');
  });

  it('enforces signed int64 boundaries for classic Stellar amounts', () => {
    expect(xlmToStroops('922337203685.4775807')).toBe(MAX_INT64_STROOPS);
    expect(stroopsToXlm(MAX_INT64_STROOPS)).toBe('922337203685.4775807');

    expect(xlmToStroops('-922337203685.4775808')).toBe(MIN_INT64_STROOPS);
    expect(stroopsToXlm(MIN_INT64_STROOPS)).toBe('-922337203685.4775808');

    expect(() => xlmToStroops('922337203685.4775808')).toThrow(StellarKitError);
    expect(() => xlmToStroops('-922337203685.4775809')).toThrow(StellarKitError);
    expect(() => stroopsToXlm(MAX_INT64_STROOPS + 1n)).toThrow(StellarKitError);
  });

  it('supports arbitrary 0..36 decimals and i128/u128 Soroban token balances', () => {
    const maxI128 = (1n << 127n) - 1n;
    const formatted = formatTokenAmount(maxI128, 18);
    expect(parseTokenAmount(formatted, 18)).toBe(maxI128);

    const minI128 = -(1n << 127n);
    const formattedNeg = formatTokenAmount(minI128, 18);
    expect(parseTokenAmount(formattedNeg, 18)).toBe(minI128);

    expect(parseUnits('12345', 0)).toBe(12345n);
    expect(formatUnits(12345n, 0)).toBe('12345');

    expect(parseTokenAmount('1.000000000000000000000000000000000001', 36)).toBe(10n ** 36n + 1n);
    expect(formatTokenAmount(10n ** 36n + 1n, 36)).toBe('1.000000000000000000000000000000000001');
  });

  it('rejects scientific notation, NaN, Infinity, excess decimals, and invalid decimals with StellarKitError', () => {
    const invalidInputs: Array<string | number> = [
      '1e-7',
      '1E+5',
      1e-7,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      '0.00000001', // 8 decimals > 7
      '',
      'abc',
      '12.34.56',
    ];

    for (const bad of invalidInputs) {
      expect(() => xlmToStroops(bad)).toThrow(StellarKitError);
      try {
        xlmToStroops(bad);
      } catch (err) {
        expect((err as StellarKitError).code).toBe(StellarErrorCode.TRANSACTION_MALFORMED);
      }
    }

    expect(() => parseTokenAmount('1', -1)).toThrow(StellarKitError);
    expect(() => parseTokenAmount('1', 37)).toThrow(StellarKitError);
    expect(() => formatTokenAmount(1n, 37)).toThrow(StellarKitError);
  });

  it('validates classic Stellar amounts with isValidStellarAmount', () => {
    expect(isValidStellarAmount('0.0000001')).toBe(true);
    expect(isValidStellarAmount('922337203685.4775807')).toBe(true);
    expect(isValidStellarAmount(100)).toBe(true);

    expect(isValidStellarAmount('0')).toBe(false);
    expect(isValidStellarAmount('-1')).toBe(false);
    expect(isValidStellarAmount('0.00000001')).toBe(false);
    expect(isValidStellarAmount('922337203685.4775808')).toBe(false);
    expect(isValidStellarAmount('1e5')).toBe(false);
    expect(isValidStellarAmount(Number.NaN)).toBe(false);
  });

  it('supports numeric and integer-string unit inputs and rejects invalid unit values', () => {
    expect(formatTokenAmount(123, 2)).toBe('1.23');
    expect(formatTokenAmount(' 1234 ', 2)).toBe('12.34');
    expect(formatTokenAmount(' 42 ', 0)).toBe('42');
    expect(formatTokenAmount(-5, 0)).toBe('-5');
    expect(stroopsToXlm(100)).toBe('0.00001');
    expect(stroopsToXlm(' 100 ')).toBe('0.00001');

    expect(() => formatTokenAmount(Number.NaN, 2)).toThrow(StellarKitError);
    expect(() => formatTokenAmount(1.5, 2)).toThrow(StellarKitError);
    expect(() => formatTokenAmount('abc', 2)).toThrow(StellarKitError);
    expect(() => formatTokenAmount({} as unknown as bigint, 2)).toThrow(StellarKitError);
    expect(() => formatTokenAmount(true as unknown as bigint, 2)).toThrow(StellarKitError);
    expect(() => parseTokenAmount(true as unknown as string, 7)).toThrow(StellarKitError);
  });

  it('rejects invalid maxFractionDigits values', () => {
    expect(() => formatTokenAmount(1n, 7, { maxFractionDigits: -1 })).toThrow(StellarKitError);
    expect(() => formatTokenAmount(1n, 7, { maxFractionDigits: 1.5 })).toThrow(StellarKitError);
    expect(formatTokenAmount(1n, 7, { maxFractionDigits: 1 })).toBe('0');
  });
});
