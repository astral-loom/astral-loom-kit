import { describe, expect, it } from 'vitest';
import { Keypair, MuxedAccount, Account } from '@stellar/stellar-sdk';
import {
  assertValidAccountOrContract,
  assertValidAssetCode,
  assertValidContractId,
  assertValidMuxedAccount,
  assertValidPositiveAmount,
  assertValidPublicKey,
} from './validators';
import { StellarErrorCode, StellarKitError } from '../errors';

const VALID_PUBLIC_KEY = Keypair.random().publicKey();
const VALID_CONTRACT_ID = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
const VALID_MUXED_ACCOUNT = new MuxedAccount(
  new Account(VALID_PUBLIC_KEY, '1'),
  '12345',
).accountId();

function corruptChecksum(strKey: string): string {
  const last = strKey.at(-1);
  return strKey.slice(0, -1) + (last === 'A' ? 'B' : 'A');
}

describe('StrKey and asset validators', () => {
  describe('assertValidPublicKey', () => {
    it('returns trimmed valid G... public key', () => {
      expect(assertValidPublicKey(`  ${VALID_PUBLIC_KEY}  `)).toBe(VALID_PUBLIC_KEY);
    });

    it('rejects corrupted checksum, wrong prefix, whitespace-only, and control chars', () => {
      for (const bad of [
        corruptChecksum(VALID_PUBLIC_KEY),
        VALID_CONTRACT_ID,
        VALID_MUXED_ACCOUNT,
        '   ',
        `${VALID_PUBLIC_KEY}\n`,
        123,
        null,
      ]) {
        expect(() => assertValidPublicKey(bad, 'sender')).toThrowError(StellarKitError);
        try {
          assertValidPublicKey(bad, 'sender');
        } catch (err) {
          expect(err).toBeInstanceOf(StellarKitError);
          expect((err as StellarKitError).code).toBe(StellarErrorCode.INVALID_INPUT);
          expect((err as StellarKitError).message).toContain('sender');
        }
      }
    });
  });

  describe('assertValidContractId', () => {
    it('returns trimmed valid C... contract ID', () => {
      expect(assertValidContractId(` ${VALID_CONTRACT_ID} `)).toBe(VALID_CONTRACT_ID);
    });

    it('rejects corrupted checksum and wrong prefix', () => {
      expect(() => assertValidContractId(corruptChecksum(VALID_CONTRACT_ID))).toThrowError(
        StellarKitError,
      );
      expect(() => assertValidContractId(VALID_PUBLIC_KEY)).toThrowError(StellarKitError);
    });
  });

  describe('assertValidAccountOrContract', () => {
    it('accepts both G... and C... addresses', () => {
      expect(assertValidAccountOrContract(VALID_PUBLIC_KEY)).toBe(VALID_PUBLIC_KEY);
      expect(assertValidAccountOrContract(VALID_CONTRACT_ID)).toBe(VALID_CONTRACT_ID);
    });

    it('rejects M... muxed accounts and invalid strings', () => {
      expect(() => assertValidAccountOrContract(VALID_MUXED_ACCOUNT)).toThrowError(StellarKitError);
      expect(() => assertValidAccountOrContract('invalid')).toThrowError(StellarKitError);
    });
  });

  describe('assertValidMuxedAccount', () => {
    it('returns trimmed valid M... muxed account', () => {
      expect(assertValidMuxedAccount(` ${VALID_MUXED_ACCOUNT} `)).toBe(VALID_MUXED_ACCOUNT);
    });

    it('rejects corrupted checksum and G... keys', () => {
      expect(() => assertValidMuxedAccount(corruptChecksum(VALID_MUXED_ACCOUNT))).toThrowError(
        StellarKitError,
      );
      expect(() => assertValidMuxedAccount(VALID_PUBLIC_KEY)).toThrowError(StellarKitError);
    });
  });

  describe('assertValidAssetCode', () => {
    it('accepts 1-12 alphanumeric ASCII codes', () => {
      expect(assertValidAssetCode(' USDC ')).toBe('USDC');
      expect(assertValidAssetCode('A')).toBe('A');
      expect(assertValidAssetCode('ABCDEFGHIJ12')).toBe('ABCDEFGHIJ12');
    });

    it('rejects >12 chars, non-alphanumeric, whitespace-only, and control chars', () => {
      for (const bad of ['ABCDEFGHIJKLM', 'USD-C', '   ', 'USDC\x00', '']) {
        expect(() => assertValidAssetCode(bad, 'asset')).toThrowError(StellarKitError);
      }
    });
  });

  describe('assertValidPositiveAmount', () => {
    it('accepts positive decimal strings and finite positive numbers', () => {
      expect(assertValidPositiveAmount(' 10.50 ')).toBe('10.50');
      expect(assertValidPositiveAmount('0.0000001')).toBe('0.0000001');
      expect(assertValidPositiveAmount(25)).toBe('25');
    });

    it('rejects zero, negative, NaN, Infinity, whitespace-only, and control chars', () => {
      for (const bad of ['0', '0.00', '-5', 'abc', '   ', '10\t', 0, -1, Number.NaN, Infinity]) {
        expect(() => assertValidPositiveAmount(bad, 'paymentAmount')).toThrowError(StellarKitError);
      }
    });
  });
});
