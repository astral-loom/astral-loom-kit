import { Account, MuxedAccount, StrKey } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';

const MAX_UINT64 = 18446744073709551615n; // 2^64 - 1
const UNSIGNED_INT_PATTERN = /^\d+$/;

export interface DecodedMuxedAccount {
  basePublicKey: string;
  id: string;
}

function parseMuxedId(id: string | bigint): bigint {
  if (typeof id === 'bigint') {
    if (id < 0n || id > MAX_UINT64) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        `Muxed account ID must be an unsigned 64-bit integer between 0 and ${MAX_UINT64.toString()}.`,
      );
    }
    return id;
  }

  if (typeof id !== 'string' || !UNSIGNED_INT_PATTERN.test(id)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'Muxed account ID must be a non-negative base-10 integer string or bigint.',
    );
  }

  const parsed = BigInt(id);
  if (parsed < 0n || parsed > MAX_UINT64) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Muxed account ID must be an unsigned 64-bit integer between 0 and ${MAX_UINT64.toString()}.`,
    );
  }
  return parsed;
}

/**
 * Encodes a base Ed25519 Stellar public key (`G...`) and a 64-bit unsigned integer ID
 * into a SEP-0023 muxed account address (`M...`).
 */
export function encodeMuxedAccount(basePublicKey: string, id: string | bigint): string {
  if (typeof basePublicKey !== 'string' || !StrKey.isValidEd25519PublicKey(basePublicKey)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid Stellar Ed25519 public key: ${String(basePublicKey)}`,
    );
  }

  const parsedId = parseMuxedId(id);
  const muxed = new MuxedAccount(new Account(basePublicKey, '0'), parsedId.toString());
  return muxed.accountId();
}

/**
 * Decodes a SEP-0023 muxed account address (`M...`) into its base Ed25519 public key (`G...`)
 * and 64-bit unsigned integer ID string.
 */
export function decodeMuxedAccount(muxedAddress: string): DecodedMuxedAccount {
  if (typeof muxedAddress !== 'string' || !StrKey.isValidMed25519PublicKey(muxedAddress)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid Stellar muxed account address: ${String(muxedAddress)}`,
    );
  }

  const muxed = MuxedAccount.fromAddress(muxedAddress, '0');
  return {
    basePublicKey: muxed.baseAccount().accountId(),
    id: muxed.id(),
  };
}

/**
 * Returns true if the given string is a valid SEP-0023 muxed account address (`M...`).
 */
export function isMuxedAccount(address: string): boolean {
  return typeof address === 'string' && StrKey.isValidMed25519PublicKey(address);
}
