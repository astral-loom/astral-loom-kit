import {
  FeeBumpTransaction,
  Keypair,
  MuxedAccount,
  StrKey,
  Transaction,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';
import { NETWORK_PRESETS, getNetwork, type NetworkName } from '../network';

/** Maximum serialized transaction envelope size allowed by Stellar core (bytes). */
export const MAX_TX_XDR_BYTES = 65_536;

/** Conservative default ceiling for the total number of Soroban footprint entries. */
export const MAX_SOROBAN_FOOTPRINT_ENTRIES = 100;

/** Conservative default ceiling for read-only Soroban footprint entries. */
export const MAX_SOROBAN_READ_ONLY_ENTRIES = 100;

/** Conservative default ceiling for read-write Soroban footprint entries. */
export const MAX_SOROBAN_READ_WRITE_ENTRIES = 100;

export interface PreSubmissionValidationOptions {
  /** Maximum XDR envelope size in bytes. Defaults to 65536. */
  maxXdrBytes?: number;
  /** Maximum total Soroban footprint entries. Defaults to 100. */
  maxFootprintEntries?: number;
  /** Maximum read-only Soroban footprint entries. Defaults to 100. */
  maxReadOnlyEntries?: number;
  /** Maximum read-write Soroban footprint entries. Defaults to 100. */
  maxReadWriteEntries?: number;
}

export interface SorobanFootprintSummary {
  readOnly: number;
  readWrite: number;
  total: number;
}

export interface PreSubmissionValidationResult {
  valid: boolean;
  /** Raw decoded XDR byte length of the transaction envelope. */
  xdrBytes: number;
  /** Length of the base64-encoded XDR string. */
  xdrBase64Length: number;
  /** Soroban footprint counts, or null for non-Soroban transactions. */
  footprint: SorobanFootprintSummary | null;
  /** Human-readable limit violations. Empty when valid. */
  violations: string[];
}

function getTransactionForEnvelope(envelope: xdr.TransactionEnvelope): xdr.Transaction | null {
  if (envelope.type === 'envelopeTypeTx') {
    return envelope.v1.tx;
  }
  if (envelope.type === 'envelopeTypeTxFeeBump') {
    const inner = envelope.feeBump.tx.innerTx;
    if (inner.type === 'envelopeTypeTx') {
      return inner.v1.tx;
    }
  }
  return null;
}

function extractFootprintFromBase64(xdrBase64: string): SorobanFootprintSummary | null {
  let envelope: xdr.TransactionEnvelope;
  try {
    envelope = xdr.TransactionEnvelope.fromXDR(xdrBase64, 'base64');
  } catch (error) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'Transaction XDR could not be decoded for pre-submission validation.',
      error,
    );
  }

  const tx = getTransactionForEnvelope(envelope);
  if (!tx || tx.ext.type !== 'sorobanData') {
    return null;
  }

  const footprint = tx.ext.sorobanData.resources.footprint;
  const readOnly = footprint.readOnly.length;
  const readWrite = footprint.readWrite.length;
  return { readOnly, readWrite, total: readOnly + readWrite };
}

/**
 * Validates a transaction before submission against XDR byte-size and Soroban
 * footprint entry ceilings. Accepts a built `Transaction` or a base64 XDR string.
 */
export function validatePreSubmissionTx(
  transaction: Transaction | string,
  options: PreSubmissionValidationOptions = {},
): PreSubmissionValidationResult {
  const xdrBase64 = typeof transaction === 'string' ? transaction.trim() : transaction.toXDR();
  const xdrBytes = Buffer.from(xdrBase64, 'base64').length;
  const footprint = extractFootprintFromBase64(xdrBase64);

  const maxXdrBytes = options.maxXdrBytes ?? MAX_TX_XDR_BYTES;
  const maxFootprintEntries = options.maxFootprintEntries ?? MAX_SOROBAN_FOOTPRINT_ENTRIES;
  const maxReadOnlyEntries = options.maxReadOnlyEntries ?? MAX_SOROBAN_READ_ONLY_ENTRIES;
  const maxReadWriteEntries = options.maxReadWriteEntries ?? MAX_SOROBAN_READ_WRITE_ENTRIES;

  const violations: string[] = [];

  if (xdrBytes > maxXdrBytes) {
    violations.push(
      `Transaction XDR size ${xdrBytes} bytes exceeds the ${maxXdrBytes}-byte ceiling.`,
    );
  }

  if (footprint) {
    if (footprint.total > maxFootprintEntries) {
      violations.push(
        `Soroban footprint has ${footprint.total} entries, exceeding the ${maxFootprintEntries}-entry ceiling.`,
      );
    }
    if (footprint.readOnly > maxReadOnlyEntries) {
      violations.push(
        `Soroban read-only footprint has ${footprint.readOnly} entries, exceeding the ${maxReadOnlyEntries}-entry ceiling.`,
      );
    }
    if (footprint.readWrite > maxReadWriteEntries) {
      violations.push(
        `Soroban read-write footprint has ${footprint.readWrite} entries, exceeding the ${maxReadWriteEntries}-entry ceiling.`,
      );
    }
  }

  return {
    valid: violations.length === 0,
    xdrBytes,
    xdrBase64Length: xdrBase64.length,
    footprint,
    violations,
  };
}

/**
 * Throws a typed `StellarKitError` when the transaction exceeds XDR byte-size
 * or Soroban footprint ceilings.
 */
export function assertPreSubmissionTxValid(
  transaction: Transaction | string,
  options: PreSubmissionValidationOptions = {},
): PreSubmissionValidationResult {
  const result = validatePreSubmissionTx(transaction, options);
  if (!result.valid) {
    const sizeExceeded = result.violations.some((violation) =>
      violation.startsWith('Transaction XDR size'),
    );
    const code = sizeExceeded
      ? StellarErrorCode.TRANSACTION_TOO_LARGE
      : StellarErrorCode.FOOTPRINT_LIMIT_EXCEEDED;
    throw new StellarKitError(code, result.violations.join(' '), result);
  }
  return result;
}

function extractBasePublicKey(address: string): string | null {
  if (StrKey.isValidEd25519PublicKey(address)) {
    return address;
  }
  if (StrKey.isValidMed25519PublicKey(address)) {
    return MuxedAccount.fromAddress(address, '0').baseAccount().accountId();
  }
  return null;
}

function hasValidSignatureForKey(tx: Transaction | FeeBumpTransaction, keypair: Keypair): boolean {
  const hash = tx.hash();
  return tx.signatures.some((decorated) => {
    try {
      const sigBytes =
        decorated.signature instanceof Uint8Array ? decorated.signature : decorated.signature.value;
      return keypair.verify(hash, Buffer.from(sigBytes));
    } catch {
      return false;
    }
  });
}

/**
 * Verifies that a `Transaction`, `FeeBumpTransaction`, or base64 XDR string
 * matches the expected Stellar `network` passphrase before signing or submitting.
 *
 * - For `Transaction` / `FeeBumpTransaction` instances, compares
 *   `transaction.networkPassphrase` directly against `getNetwork(network).networkPassphrase`.
 * - For base64 XDR strings, decodes the envelope and, when signatures are present,
 *   detects cross-network signatures signed for a different Stellar network.
 *
 * Throws `StellarKitError(NETWORK_MISMATCH)` on passphrase divergence and
 * `StellarKitError(TRANSACTION_MALFORMED)` when the transaction or XDR is invalid.
 */
export function verifyTransactionNetwork(
  transaction: Transaction | FeeBumpTransaction | string,
  network: NetworkName,
): Transaction | FeeBumpTransaction {
  const expectedConfig = getNetwork(network);
  const expectedPassphrase = expectedConfig.networkPassphrase;

  if (typeof transaction !== 'string') {
    if (!transaction || typeof transaction !== 'object') {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        'Expected a valid Stellar Transaction or base64 XDR string.',
      );
    }
    const actualPassphrase = transaction.networkPassphrase;
    if (typeof actualPassphrase !== 'string' || !actualPassphrase.trim()) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        'Transaction is missing a valid networkPassphrase.',
      );
    }
    if (actualPassphrase !== expectedPassphrase) {
      throw new StellarKitError(
        StellarErrorCode.NETWORK_MISMATCH,
        `Transaction network passphrase mismatch: expected "${network}" (${expectedPassphrase}), but received "${actualPassphrase}".`,
      );
    }
    return transaction;
  }

  const trimmed = transaction.trim();
  if (!trimmed) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'Transaction XDR string must be non-empty.',
    );
  }

  let decoded: Transaction | FeeBumpTransaction;
  try {
    decoded = TransactionBuilder.fromXDR(trimmed, expectedPassphrase);
  } catch (error) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'Transaction XDR is malformed and could not be decoded.',
      error,
    );
  }

  if (decoded.signatures.length > 0) {
    const sourceAddress =
      decoded instanceof FeeBumpTransaction ? decoded.feeSource : decoded.source;
    const baseKey = extractBasePublicKey(sourceAddress);

    if (baseKey) {
      const keypair = Keypair.fromPublicKey(baseKey);
      if (!hasValidSignatureForKey(decoded, keypair)) {
        for (const preset of Object.values(NETWORK_PRESETS)) {
          if (preset.networkPassphrase === expectedPassphrase) {
            continue;
          }
          const candidate = TransactionBuilder.fromXDR(trimmed, preset.networkPassphrase);
          if (hasValidSignatureForKey(candidate, keypair)) {
            throw new StellarKitError(
              StellarErrorCode.NETWORK_MISMATCH,
              `Transaction XDR network passphrase mismatch: expected "${network}" (${expectedPassphrase}), but signature matches "${preset.name}" (${preset.networkPassphrase}).`,
            );
          }
        }
      }
    }
  }

  return decoded;
}
