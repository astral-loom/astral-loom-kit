import { StrKey } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';

// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_REGEX = /[\x00-\x1F\x7F]/;
const ASSET_CODE_REGEX = /^[A-Za-z0-9]{1,12}$/;
const POSITIVE_AMOUNT_REGEX = /^(?:\d+(?:\.\d+)?|\.\d+)$/;

function normalizeStringInput(value: unknown, fieldName: string): string {
  if (typeof value !== 'string') {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${fieldName} must be a non-empty string.`,
    );
  }
  if (CONTROL_CHAR_REGEX.test(value)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${fieldName} must not contain control characters.`,
    );
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${fieldName} must be a non-empty string.`,
    );
  }
  return trimmed;
}

/**
 * Validates a Stellar Ed25519 public key (`G...`) including StrKey checksum integrity.
 * Returns the trimmed valid key or throws `StellarKitError(INVALID_INPUT)`.
 */
export function assertValidPublicKey(value: unknown, fieldName = 'publicKey'): string {
  const trimmed = normalizeStringInput(value, fieldName);
  if (!StrKey.isValidEd25519PublicKey(trimmed)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${fieldName} is not a valid Stellar Ed25519 public key (expected G...).`,
    );
  }
  return trimmed;
}

/**
 * Validates a Soroban contract ID (`C...`) including StrKey checksum integrity.
 * Returns the trimmed valid contract ID or throws `StellarKitError(INVALID_INPUT)`.
 */
export function assertValidContractId(value: unknown, fieldName = 'contractId'): string {
  const trimmed = normalizeStringInput(value, fieldName);
  if (!StrKey.isValidContract(trimmed)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${fieldName} is not a valid Soroban contract ID (expected C...).`,
    );
  }
  return trimmed;
}

/**
 * Validates either a Stellar Ed25519 public key (`G...`) or Soroban contract ID (`C...`).
 * Returns the trimmed valid address or throws `StellarKitError(INVALID_INPUT)`.
 */
export function assertValidAccountOrContract(value: unknown, fieldName = 'address'): string {
  const trimmed = normalizeStringInput(value, fieldName);
  if (!StrKey.isValidEd25519PublicKey(trimmed) && !StrKey.isValidContract(trimmed)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${fieldName} is not a valid Stellar account (G...) or Soroban contract ID (C...).`,
    );
  }
  return trimmed;
}

/**
 * Validates a Stellar muxed account address (`M...`) including StrKey checksum integrity.
 * Returns the trimmed valid muxed account or throws `StellarKitError(INVALID_INPUT)`.
 */
export function assertValidMuxedAccount(value: unknown, fieldName = 'muxedAccount'): string {
  const trimmed = normalizeStringInput(value, fieldName);
  if (!StrKey.isValidMed25519PublicKey(trimmed)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${fieldName} is not a valid Stellar muxed account (expected M...).`,
    );
  }
  return trimmed;
}

/**
 * Validates a Stellar asset code (1-12 ASCII alphanumeric characters).
 * Returns the trimmed valid asset code or throws `StellarKitError(INVALID_INPUT)`.
 */
export function assertValidAssetCode(value: unknown, fieldName = 'assetCode'): string {
  const trimmed = normalizeStringInput(value, fieldName);
  if (!ASSET_CODE_REGEX.test(trimmed)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${fieldName} must be 1 to 12 alphanumeric ASCII characters.`,
    );
  }
  return trimmed;
}

/**
 * Validates a positive decimal amount string or finite positive number.
 * Returns the trimmed valid amount string or throws `StellarKitError(INVALID_INPUT)`.
 */
export function assertValidPositiveAmount(value: unknown, fieldName = 'amount'): string {
  let raw: string;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        `${fieldName} must be a positive finite number.`,
      );
    }
    raw = String(value);
  } else {
    raw = normalizeStringInput(value, fieldName);
  }

  if (!POSITIVE_AMOUNT_REGEX.test(raw)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${fieldName} must be a positive decimal amount.`,
    );
  }

  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${fieldName} must be greater than zero.`,
    );
  }

  return raw;
}
