/**
 * Standard error codes produced by `mapStellarError` and `StellarKitError`.
 *
 * Use these codes to branch on the kind of failure without parsing messages.
 *
 * @example
 * ```ts
 * import { mapStellarError, StellarErrorCode } from 'astral-loom-kit';
 *
 * const mapped = mapStellarError({ error: 'HostError: Error(Contract, #1)' });
 * if (mapped.code === StellarErrorCode.SIMULATION_FAILED) {
 *   console.error(mapped.message);
 * }
 * ```
 */
export enum StellarErrorCode {
  /** The source account does not have enough balance for the operation. */
  INSUFFICIENT_BALANCE = 'INSUFFICIENT_BALANCE',
  /** The asset trustline is missing on the account. */
  TRUSTLINE_NOT_ESTABLISHED = 'TRUSTLINE_NOT_ESTABLISHED',
  /** Transaction authorization or signature validation failed. */
  BAD_AUTH = 'BAD_AUTH',
  /** The transaction structure or one of its operations is malformed. */
  TRANSACTION_MALFORMED = 'TRANSACTION_MALFORMED',
  /** The account sequence number is out of date or invalid. */
  BAD_SEQUENCE = 'BAD_SEQUENCE',
  /** Soroban contract simulation failed. */
  SIMULATION_FAILED = 'SIMULATION_FAILED',
  /** Soroban execution exceeded CPU or memory resource limits. */
  RESOURCE_EXHAUSTED = 'RESOURCE_EXHAUSTED',
  /** Expired Soroban contract data must be restored before invocation. */
  RESTORE_REQUIRED = 'RESTORE_REQUIRED',
  /** An input value or parameter failed validation. */
  VALIDATION_ERROR = 'VALIDATION_ERROR',
  /** An HTTP request to a remote service failed. */
  HTTP_ERROR = 'HTTP_ERROR',
  /** The failure did not match any known Stellar error pattern. */
  UNKNOWN_ERROR = 'UNKNOWN_ERROR',
}

/**
 * A mapped Stellar error with a stable code, a human-readable message and the
 * original value that caused the failure.
 *
 * @example
 * ```ts
 * import { mapStellarError, MappedError } from 'astral-loom-kit';
 *
 * const mapped: MappedError = mapStellarError(new Error('Bad sequence'));
 * console.log(mapped.code, mapped.message);
 * ```
 */
export interface MappedError {
  /** Stable error code for the failure. */
  code: StellarErrorCode;
  /** Human-readable explanation of the failure. */
  message: string;
  /** The original error value before mapping. */
  originalError: unknown;
}

/**
 * Error thrown by Astral Loom Kit helpers. It extends the built-in `Error` and
 * carries a stable {@link StellarErrorCode} plus the original error value.
 *
 * @example
 * ```ts
 * import { StellarKitError, StellarErrorCode } from 'astral-loom-kit';
 *
 * try {
 *   throw new StellarKitError(StellarErrorCode.VALIDATION_ERROR, 'Invalid asset');
 * } catch (error) {
 *   if (error instanceof StellarKitError) {
 *     console.log(error.code, error.message);
 *   }
 * }
 * ```
 */
export class StellarKitError extends Error implements MappedError {
  /** Stable error code for the failure. */
  readonly code: StellarErrorCode;
  /** The original error value before mapping. */
  readonly originalError: unknown;

  /**
   * Create a new `StellarKitError`.
   *
   * @param code - Stable error code for the failure.
   * @param message - Human-readable explanation of the failure.
   * @param originalError - The original error value, if any.
   */
  constructor(code: StellarErrorCode, message: string, originalError?: unknown) {
    super(message);
    this.name = 'StellarKitError';
    this.code = code;
    this.originalError = originalError ?? null;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  /**
   * Build a `StellarKitError` from an object that already has a mapped shape.
   *
   * @param mapped - The mapped error object to convert.
   * @returns A new `StellarKitError` instance.
   */
  static fromMapped(mapped: MappedError): StellarKitError {
    return new StellarKitError(mapped.code, mapped.message, mapped.originalError);
  }

  /**
   * Convert any thrown value into a `StellarKitError`.
   *
   * Existing `StellarKitError` instances are returned unchanged. Other values
   * are mapped through {@link mapStellarError}.
   *
   * @param error - The value to convert.
   * @returns A `StellarKitError` instance.
   */
  static from(error: unknown): StellarKitError {
    if (error instanceof StellarKitError) return error;
    return StellarKitError.fromMapped(mapStellarError(error));
  }
}

/**
 * Maps a raw Horizon or Stellar SDK / Soroban error to a human-readable message and standard error code.
 *
 * @param error - Raw Horizon response, SDK error, or thrown value to map.
 * @returns A mapped error with a stable code, a readable message and the original value.
 *
 * @example
 * ```ts
 * import { mapStellarError, StellarErrorCode } from 'astral-loom-kit';
 *
 * const mapped = mapStellarError(new Error('op_underfunded'));
 * console.log(mapped.code === StellarErrorCode.INSUFFICIENT_BALANCE);
 * ```
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function mapStellarError(error: any): MappedError {
  const result: MappedError = {
    code: StellarErrorCode.UNKNOWN_ERROR,
    message: 'An unknown error occurred.',
    originalError: error,
  };

  if (!error) return result;

  // Check Soroban simulation error payloads
  const simulationError = error.error || error.simulation?.error || error.result?.error;
  if (typeof simulationError === 'string') {
    const simLower = simulationError.toLowerCase();
    if (
      simLower.includes('restore') ||
      simLower.includes('restorepreamble') ||
      simLower.includes('expired')
    ) {
      result.code = StellarErrorCode.RESTORE_REQUIRED;
      result.message = 'Soroban contract data has expired and must be restored before invocation.';
      return result;
    }
    if (
      simLower.includes('resource') ||
      simLower.includes('budget') ||
      simLower.includes('exceeded') ||
      simLower.includes('cpu limit')
    ) {
      result.code = StellarErrorCode.RESOURCE_EXHAUSTED;
      result.message = 'Soroban execution exceeded compute or memory resource limits.';
      return result;
    }
    result.code = StellarErrorCode.SIMULATION_FAILED;
    result.message = `Soroban simulation failed: ${simulationError}`;
    return result;
  }

  // Check Horizon response errors
  if (error.response && error.response.data) {
    const data = error.response.data;
    const extras = data.extras;

    if (data.status === 400 && data.title === 'Transaction Malformed') {
      result.code = StellarErrorCode.TRANSACTION_MALFORMED;
      result.message = 'The transaction is malformed and could not be processed.';
    }

    if (extras && extras.result_codes) {
      const txCode = extras.result_codes.transaction;
      const opCodes = extras.result_codes.operations || [];

      if (txCode === 'tx_bad_seq') {
        result.code = StellarErrorCode.BAD_SEQUENCE;
        result.message = 'Transaction sequence number is invalid. Please refresh and try again.';
      } else if (txCode === 'tx_bad_auth') {
        result.code = StellarErrorCode.BAD_AUTH;
        result.message = 'Transaction authorization failed. Check your signature.';
      }

      // Check operation codes
      if (opCodes.includes('op_underfunded')) {
        result.code = StellarErrorCode.INSUFFICIENT_BALANCE;
        result.message = 'Insufficient balance to complete this operation.';
      } else if (opCodes.includes('op_no_trust')) {
        result.code = StellarErrorCode.TRUSTLINE_NOT_ESTABLISHED;
        result.message = 'Trustline not established for the asset.';
      }
    }
  } else if (error.message) {
    // Basic string matching as fallback
    const msg = error.message.toLowerCase();
    if (msg.includes('restore') || msg.includes('expired') || msg.includes('restorepreamble')) {
      result.code = StellarErrorCode.RESTORE_REQUIRED;
      result.message = 'Soroban contract data has expired and must be restored before invocation.';
    } else if (
      msg.includes('resource limit') ||
      msg.includes('budget exceeded') ||
      msg.includes('exceeded compute')
    ) {
      result.code = StellarErrorCode.RESOURCE_EXHAUSTED;
      result.message = 'Soroban execution exceeded compute or memory resource limits.';
    } else if (
      msg.includes('simulation failed') ||
      msg.includes('hosterror') ||
      msg.includes('contract error')
    ) {
      result.code = StellarErrorCode.SIMULATION_FAILED;
      result.message = error.message;
    } else if (msg.includes('insufficient balance') || msg.includes('underfunded')) {
      result.code = StellarErrorCode.INSUFFICIENT_BALANCE;
      result.message = 'Insufficient balance to complete this operation.';
    } else if (msg.includes('no trust') || msg.includes('trustline not established')) {
      result.code = StellarErrorCode.TRUSTLINE_NOT_ESTABLISHED;
      result.message = 'Trustline not established for the asset.';
    } else if (msg.includes('bad auth') || msg.includes('signature')) {
      result.code = StellarErrorCode.BAD_AUTH;
      result.message = 'Transaction authorization failed. Check your signature.';
    } else if (msg.includes('bad sequence')) {
      result.code = StellarErrorCode.BAD_SEQUENCE;
      result.message = 'Transaction sequence number is invalid. Please refresh and try again.';
    }
  }

  // A generic message hid real SDK failures such as "accountId is invalid", so keep
  // the underlying text whenever nothing was recognised.
  if (result.code === StellarErrorCode.UNKNOWN_ERROR && error.message) {
    result.message = error.message;
  }

  return result;
}
