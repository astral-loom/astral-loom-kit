import { describe, it, expect } from 'vitest';
import { Keypair } from '@stellar/stellar-sdk';
import { encodeMuxedAccount, decodeMuxedAccount, isMuxedAccount } from './muxed';
import { StellarErrorCode, StellarKitError } from '../errors';

describe('SEP-0023 muxed accounts', () => {
  const baseKey = Keypair.random().publicKey();

  it('encodes and decodes a muxed account round-trip with string and bigint IDs', () => {
    const muxedFromString = encodeMuxedAccount(baseKey, '123456789');
    const muxedFromBigInt = encodeMuxedAccount(baseKey, 123456789n);

    expect(muxedFromString).toBe(muxedFromBigInt);
    expect(muxedFromString.startsWith('M')).toBe(true);
    expect(isMuxedAccount(muxedFromString)).toBe(true);
    expect(isMuxedAccount(baseKey)).toBe(false);

    const decoded = decodeMuxedAccount(muxedFromString);
    expect(decoded).toEqual({
      basePublicKey: baseKey,
      id: '123456789',
    });
  });

  it('handles 0 and 2^64 - 1 boundary IDs accurately', () => {
    const zeroMuxed = encodeMuxedAccount(baseKey, 0n);
    expect(decodeMuxedAccount(zeroMuxed)).toEqual({
      basePublicKey: baseKey,
      id: '0',
    });

    const maxUint64 = '18446744073709551615';
    const maxMuxed = encodeMuxedAccount(baseKey, maxUint64);
    expect(decodeMuxedAccount(maxMuxed)).toEqual({
      basePublicKey: baseKey,
      id: maxUint64,
    });
  });

  it('rejects negative IDs and overflowing uint64 values with StellarKitError', () => {
    expect(() => encodeMuxedAccount(baseKey, -1n)).toThrow(StellarKitError);
    expect(() => encodeMuxedAccount(baseKey, '-1')).toThrow(StellarKitError);
    expect(() => encodeMuxedAccount(baseKey, 18446744073709551616n)).toThrow(StellarKitError);
    expect(() => encodeMuxedAccount(baseKey, '18446744073709551616')).toThrow(StellarKitError);
    expect(() => encodeMuxedAccount(baseKey, '12.34')).toThrow(StellarKitError);
    expect(() => encodeMuxedAccount(baseKey, 'abc')).toThrow(StellarKitError);
  });

  it('rejects invalid base public keys and invalid muxed addresses with StellarKitError', () => {
    try {
      encodeMuxedAccount('INVALID_KEY', '1');
      expect.unreachable('should have thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(StellarKitError);
      expect((error as StellarKitError).code).toBe(StellarErrorCode.TRANSACTION_MALFORMED);
    }

    expect(() => decodeMuxedAccount(baseKey)).toThrow(StellarKitError);
    expect(() => decodeMuxedAccount('M_INVALID')).toThrow(StellarKitError);
    expect(isMuxedAccount('not-an-address')).toBe(false);
  });
});
