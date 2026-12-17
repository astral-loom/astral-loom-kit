import { Transaction, xdr } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError } from '../errors';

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
