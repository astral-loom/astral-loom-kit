import { StrKey } from '@stellar/stellar-sdk';

export enum StellarErrorCode {
  INSUFFICIENT_BALANCE = 'INSUFFICIENT_BALANCE',
  TRUSTLINE_NOT_ESTABLISHED = 'TRUSTLINE_NOT_ESTABLISHED',
  BAD_AUTH = 'BAD_AUTH',
  TRANSACTION_MALFORMED = 'TRANSACTION_MALFORMED',
  BAD_SEQUENCE = 'BAD_SEQUENCE',
  INSUFFICIENT_FEE = 'INSUFFICIENT_FEE',
  TX_EXPIRED = 'TX_EXPIRED',
  NO_DESTINATION = 'NO_DESTINATION',
  LINE_FULL = 'LINE_FULL',
  LOW_RESERVE = 'LOW_RESERVE',
  NOT_AUTHORIZED = 'NOT_AUTHORIZED',
  WALLET_NOT_INSTALLED = 'WALLET_NOT_INSTALLED',
  USER_REJECTED = 'USER_REJECTED',
  SIMULATION_FAILED = 'SIMULATION_FAILED',
  RESOURCE_EXHAUSTED = 'RESOURCE_EXHAUSTED',
  RESTORE_REQUIRED = 'RESTORE_REQUIRED',
  TRANSACTION_TOO_LARGE = 'TRANSACTION_TOO_LARGE',
  FOOTPRINT_LIMIT_EXCEEDED = 'FOOTPRINT_LIMIT_EXCEEDED',
  SIGNING_TIMEOUT = 'SIGNING_TIMEOUT',
  SIGNING_IN_PROGRESS = 'SIGNING_IN_PROGRESS',
  RATE_LIMITED = 'RATE_LIMITED',
  NETWORK_TIMEOUT = 'NETWORK_TIMEOUT',
  NETWORK_UNAVAILABLE = 'NETWORK_UNAVAILABLE',
  RPC_ERROR = 'RPC_ERROR',
  UNKNOWN_ERROR = 'UNKNOWN_ERROR',
}

export interface StellarKitErrorOptions {
  isRetryable?: boolean;
  retryAfterMs?: number;
}

export interface MappedError {
  code: StellarErrorCode;
  message: string;
  originalError: unknown;
  isRetryable: boolean;
  retryAfterMs?: number;
}

export const REDACTED_SECRET_PLACEHOLDER = '[REDACTED_STELLAR_SECRET]';

const SECRET_SEED_PATTERN = /(?<![A-Z2-7])S[A-Z2-7]{55}(?![A-Z2-7])/g;

/**
 * Redacts valid Stellar Ed25519 secret seeds (`S[A-Z2-7]{55}`) from a string
 * while leaving public keys (`G...`), contract IDs (`C...`), and other text intact.
 */
export function redactStellarSecrets(str: string): string {
  if (!str) {
    return str;
  }
  return str.replace(SECRET_SEED_PATTERN, (candidate) =>
    StrKey.isValidEd25519SecretSeed(candidate) ? REDACTED_SECRET_PLACEHOLDER : candidate,
  );
}

export interface HorizonResultCodes {
  transaction?: string;
  operations?: string[];
}

export interface SerializedStellarKitError {
  name: string;
  code: StellarErrorCode;
  message: string;
  isRetryable: boolean;
  resultCodes?: HorizonResultCodes;
  suggestedAction: string;
}

const RETRYABLE_ERROR_CODES = new Set<StellarErrorCode>([
  StellarErrorCode.BAD_SEQUENCE,
  StellarErrorCode.INSUFFICIENT_FEE,
  StellarErrorCode.TX_EXPIRED,
  StellarErrorCode.SIGNING_TIMEOUT,
  StellarErrorCode.SIGNING_IN_PROGRESS,
]);

const SUGGESTED_ACTIONS: Record<StellarErrorCode, string> = {
  [StellarErrorCode.INSUFFICIENT_BALANCE]:
    'Fund the account with enough XLM or asset balance and try again.',
  [StellarErrorCode.TRUSTLINE_NOT_ESTABLISHED]:
    'Add a trustline for this asset before transacting.',
  [StellarErrorCode.BAD_AUTH]: 'Verify the signing keypair or wallet account and sign again.',
  [StellarErrorCode.TRANSACTION_MALFORMED]:
    'Check the transaction parameters, operations, and XDR encoding.',
  [StellarErrorCode.BAD_SEQUENCE]:
    'Reload the account sequence number from Horizon and rebuild the transaction.',
  [StellarErrorCode.INSUFFICIENT_FEE]: 'Increase the transaction fee and resubmit.',
  [StellarErrorCode.TX_EXPIRED]: 'Rebuild the transaction with fresh timebounds and resubmit.',
  [StellarErrorCode.NO_DESTINATION]:
    'Verify the destination address or create the account first with createAccount.',
  [StellarErrorCode.LINE_FULL]:
    'Ask the recipient to raise their trustline limit or send a smaller amount.',
  [StellarErrorCode.LOW_RESERVE]:
    'Add more XLM to cover the account minimum base reserve requirement.',
  [StellarErrorCode.NOT_AUTHORIZED]:
    'Request asset issuer authorization for this account before transacting.',
  [StellarErrorCode.WALLET_NOT_INSTALLED]:
    'Install or enable the requested Stellar wallet extension and retry.',
  [StellarErrorCode.USER_REJECTED]: 'Prompt the user to approve the request in their wallet.',
  [StellarErrorCode.SIMULATION_FAILED]:
    'Inspect the contract method arguments and state, then re-simulate.',
  [StellarErrorCode.RESOURCE_EXHAUSTED]:
    'Reduce contract execution footprint or split the operation into smaller calls.',
  [StellarErrorCode.RESTORE_REQUIRED]:
    'Restore archived Soroban ledger entries before invoking the contract.',
  [StellarErrorCode.TRANSACTION_TOO_LARGE]:
    'Reduce the number of operations or payload size in the transaction.',
  [StellarErrorCode.FOOTPRINT_LIMIT_EXCEEDED]:
    'Reduce the number of ledger entries accessed in a single Soroban invocation.',
  [StellarErrorCode.SIGNING_TIMEOUT]: 'Retry the signing request and confirm in the wallet.',
  [StellarErrorCode.SIGNING_IN_PROGRESS]:
    'Wait for the active signing request to finish before starting another.',
  [StellarErrorCode.RATE_LIMITED]:
    'Wait for the Retry-After window to elapse and retry with backoff.',
  [StellarErrorCode.NETWORK_TIMEOUT]:
    'Retry the request or switch to a healthier Horizon/RPC endpoint.',
  [StellarErrorCode.NETWORK_UNAVAILABLE]:
    'Check network connectivity or retry against a fallback endpoint.',
  [StellarErrorCode.RPC_ERROR]:
    'Inspect the JSON-RPC error payload and retry if the error is transient.',
  [StellarErrorCode.UNKNOWN_ERROR]: 'Inspect the error details and retry if appropriate.',
};

function extractResultCodes(originalError: unknown): HorizonResultCodes | undefined {
  if (!isObject(originalError)) {
    return undefined;
  }
  if (typeof originalError.getResultCodes === 'function') {
    try {
      const codes = originalError.getResultCodes();
      if (codes && (codes.transaction || codes.operations)) {
        return {
          ...(codes.transaction ? { transaction: codes.transaction } : {}),
          ...(codes.operations ? { operations: [...codes.operations] } : {}),
        };
      }
    } catch {
      return undefined;
    }
  }
  const extrasCodes = originalError.response?.data?.extras?.result_codes;
  if (extrasCodes && (extrasCodes.transaction || extrasCodes.operations)) {
    return {
      ...(extrasCodes.transaction ? { transaction: extrasCodes.transaction } : {}),
      ...(extrasCodes.operations ? { operations: [...extrasCodes.operations] } : {}),
    };
  }
  return undefined;
}

/**
 * Typed Error subclass returned and thrown by Astral Loom Kit helpers.
 * Preserves `instanceof Error`, stack traces, and structured Stellar error codes.
 */
export class StellarKitError extends Error implements MappedError {
  public readonly code: StellarErrorCode;
  public readonly originalError: unknown;
  public readonly isRetryable: boolean;
  public readonly resultCodes?: HorizonResultCodes;
  public readonly suggestedAction: string;
  public readonly retryAfterMs?: number;

  constructor(
    code: StellarErrorCode,
    message: string,
    originalError?: unknown,
    options?: StellarKitErrorOptions,
  ) {
    super(redactStellarSecrets(message));
    this.name = 'StellarKitError';
    this.code = code;
    this.originalError = originalError;
    this.isRetryable = options?.isRetryable ?? RETRYABLE_ERROR_CODES.has(code);
    if (options?.retryAfterMs !== undefined) {
      this.retryAfterMs = options.retryAfterMs;
    }
    this.resultCodes = extractResultCodes(originalError);
    this.suggestedAction = SUGGESTED_ACTIONS[code] ?? SUGGESTED_ACTIONS.UNKNOWN_ERROR;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  /**
   * Returns a structured, log-safe representation excluding `originalError`
   * (preventing circular-reference crashes and accidental secret leakage).
   */
  public toJSON(): SerializedStellarKitError {
    return {
      name: this.name,
      code: this.code,
      message: redactStellarSecrets(this.message),
      isRetryable: this.isRetryable,
      ...(this.resultCodes ? { resultCodes: this.resultCodes } : {}),
      suggestedAction: this.suggestedAction,
    };
  }

  /**
   * Returns a single-line JSON string safe for structured log aggregators.
   */
  public toSafeString(): string {
    return JSON.stringify(this.toJSON());
  }
}

type HeaderBag = { get?: (name: string) => string | null | undefined } | Record<string, unknown>;

interface JsonRpcErrorPayload {
  code: number;
  message?: unknown;
  data?: unknown;
}

interface PotentialErrorObject {
  name?: unknown;
  code?: unknown;
  status?: unknown;
  statusCode?: unknown;
  headers?: HeaderBag;
  message?: unknown;
  error?: unknown;
  restorePreamble?: unknown;
  simulation?: { error?: unknown; restorePreamble?: unknown };
  result?: { error?: unknown };
  getResultCodes?: () => HorizonResultCodes | undefined;
  response?: {
    status?: unknown;
    statusCode?: unknown;
    headers?: HeaderBag;
    data?: {
      status?: number;
      title?: string;
      detail?: string;
      error?: unknown;
      extras?: {
        result_codes?: HorizonResultCodes;
      };
    };
  };
}

function isObject(value: unknown): value is PotentialErrorObject {
  return typeof value === 'object' && value !== null;
}

function extractHeaderValue(headers: HeaderBag | undefined, targetName: string): string | null {
  if (!headers || typeof headers !== 'object') {
    return null;
  }
  if (typeof (headers as { get?: unknown }).get === 'function') {
    const val = (headers as { get: (name: string) => string | null | undefined }).get(targetName);
    return typeof val === 'string' && val.trim() ? val.trim() : null;
  }
  const lowerTarget = targetName.toLowerCase();
  for (const [key, value] of Object.entries(headers as Record<string, unknown>)) {
    if (key.toLowerCase() === lowerTarget) {
      if (typeof value === 'string' && value.trim()) {
        return value.trim();
      }
      if (typeof value === 'number' && Number.isFinite(value)) {
        return String(value);
      }
      if (Array.isArray(value) && typeof value[0] === 'string' && value[0].trim()) {
        return value[0].trim();
      }
    }
  }
  return null;
}

/**
 * Parses an HTTP `Retry-After` header value (delta-seconds or HTTP-date)
 * into a non-negative delay in milliseconds.
 */
export function parseRetryAfterMs(
  headerValue: string | number | null | undefined,
): number | undefined {
  if (headerValue === null || headerValue === undefined) {
    return undefined;
  }
  if (typeof headerValue === 'number') {
    if (!Number.isFinite(headerValue) || headerValue < 0) {
      return undefined;
    }
    return Math.round(headerValue * 1000);
  }
  const trimmed = headerValue.trim();
  if (!trimmed) {
    return undefined;
  }
  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return Math.round(seconds * 1000);
    }
    return undefined;
  }
  const parsedDateMs = Date.parse(trimmed);
  if (!Number.isNaN(parsedDateMs)) {
    return Math.max(0, parsedDateMs - Date.now());
  }
  return undefined;
}

function extractHttpStatus(error: PotentialErrorObject): number | undefined {
  const candidates = [
    error.response?.status,
    error.response?.statusCode,
    error.response?.data?.status,
    error.status,
    error.statusCode,
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'number' && Number.isInteger(candidate) && candidate >= 100) {
      return candidate;
    }
  }
  return undefined;
}

function extractJsonRpcError(error: PotentialErrorObject): JsonRpcErrorPayload | null {
  const candidates: unknown[] = [error, error.error, error.response?.data?.error];
  for (const candidate of candidates) {
    if (typeof candidate === 'object' && candidate !== null) {
      const rec = candidate as Record<string, unknown>;
      if (
        typeof rec.code === 'number' &&
        Number.isInteger(rec.code) &&
        rec.code <= -32000 &&
        rec.code >= -32768
      ) {
        return {
          code: rec.code,
          message: rec.message,
          data: rec.data,
        };
      }
    }
  }
  return null;
}

function mapTransportOrRpcError(error: PotentialErrorObject): StellarKitError | null {
  // 1. Timeout / AbortError detection
  const name = typeof error.name === 'string' ? error.name : '';
  const errCode = typeof error.code === 'string' ? error.code : '';
  if (
    name === 'AbortError' ||
    name === 'TimeoutError' ||
    errCode === 'ECONNABORTED' ||
    errCode === 'ETIMEDOUT'
  ) {
    const msg =
      typeof error.message === 'string' && error.message.trim()
        ? error.message.trim()
        : 'Network request timed out.';
    return new StellarKitError(StellarErrorCode.NETWORK_TIMEOUT, msg, error, {
      isRetryable: true,
    });
  }

  // 2. HTTP status codes (429, 502, 503, 504)
  const httpStatus = extractHttpStatus(error);
  if (httpStatus === 429) {
    const retryAfterHeader =
      extractHeaderValue(error.response?.headers, 'retry-after') ??
      extractHeaderValue(error.headers, 'retry-after');
    const retryAfterMs = parseRetryAfterMs(retryAfterHeader);
    return new StellarKitError(
      StellarErrorCode.RATE_LIMITED,
      'Rate limit exceeded by Stellar endpoint. Please retry later.',
      error,
      { isRetryable: true, retryAfterMs },
    );
  }
  if (httpStatus === 504) {
    return new StellarKitError(
      StellarErrorCode.NETWORK_TIMEOUT,
      'Stellar endpoint timed out (HTTP 504).',
      error,
      { isRetryable: true },
    );
  }
  if (httpStatus === 502 || httpStatus === 503) {
    return new StellarKitError(
      StellarErrorCode.NETWORK_UNAVAILABLE,
      `Stellar endpoint is temporarily unavailable (HTTP ${httpStatus}).`,
      error,
      { isRetryable: true },
    );
  }

  // 3. JSON-RPC 2.0 error payloads (-32768..-32000)
  const rpcError = extractJsonRpcError(error);
  if (rpcError) {
    const rpcMessage =
      typeof rpcError.message === 'string' && rpcError.message.trim()
        ? rpcError.message.trim()
        : `JSON-RPC error ${rpcError.code}`;
    // Server/internal RPC errors (-32603, -32000..-32099) may be transient; invalid request/params are not
    const isRetryable =
      rpcError.code === -32603 || (rpcError.code <= -32000 && rpcError.code >= -32099);
    return new StellarKitError(
      StellarErrorCode.RPC_ERROR,
      `Soroban JSON-RPC error (${rpcError.code}): ${rpcMessage}`,
      error,
      { isRetryable },
    );
  }

  // 4. Low-level network errors (Node / Fetch)
  if (
    errCode === 'ECONNREFUSED' ||
    errCode === 'ENOTFOUND' ||
    errCode === 'ECONNRESET' ||
    errCode === 'EAI_AGAIN'
  ) {
    const msg =
      typeof error.message === 'string' && error.message.trim()
        ? error.message.trim()
        : `Network endpoint unavailable (${errCode}).`;
    return new StellarKitError(StellarErrorCode.NETWORK_UNAVAILABLE, msg, error, {
      isRetryable: true,
    });
  }

  return null;
}

function mapResultCodes(
  resultCodes: HorizonResultCodes,
  originalError: unknown,
): StellarKitError | null {
  const txCode = resultCodes.transaction;
  const opCodes = resultCodes.operations ?? [];

  // Operation-level codes take priority when specific
  if (opCodes.includes('op_underfunded')) {
    return new StellarKitError(
      StellarErrorCode.INSUFFICIENT_BALANCE,
      'Insufficient balance to complete this operation.',
      originalError,
    );
  }
  if (opCodes.includes('op_no_trust') || opCodes.includes('op_src_no_trust')) {
    return new StellarKitError(
      StellarErrorCode.TRUSTLINE_NOT_ESTABLISHED,
      'Trustline not established for the asset.',
      originalError,
    );
  }
  if (opCodes.includes('op_no_destination')) {
    return new StellarKitError(
      StellarErrorCode.NO_DESTINATION,
      'Destination account does not exist on the Stellar network.',
      originalError,
    );
  }
  if (opCodes.includes('op_line_full')) {
    return new StellarKitError(
      StellarErrorCode.LINE_FULL,
      'Destination trustline limit would be exceeded by this payment.',
      originalError,
    );
  }
  if (opCodes.includes('op_low_reserve')) {
    return new StellarKitError(
      StellarErrorCode.LOW_RESERVE,
      'Account does not have enough XLM to meet the minimum reserve requirement.',
      originalError,
    );
  }
  if (opCodes.includes('op_not_authorized') || opCodes.includes('op_src_not_authorized')) {
    return new StellarKitError(
      StellarErrorCode.NOT_AUTHORIZED,
      'Account is not authorized to hold or transact this asset.',
      originalError,
    );
  }

  // Transaction-level codes
  if (txCode === 'tx_bad_seq') {
    return new StellarKitError(
      StellarErrorCode.BAD_SEQUENCE,
      'Transaction sequence number is invalid. Please refresh and try again.',
      originalError,
    );
  }
  if (txCode === 'tx_bad_auth' || txCode === 'tx_bad_auth_extra') {
    return new StellarKitError(
      StellarErrorCode.BAD_AUTH,
      'Transaction authorization failed. Check your signature.',
      originalError,
    );
  }
  if (txCode === 'tx_insufficient_balance') {
    return new StellarKitError(
      StellarErrorCode.INSUFFICIENT_BALANCE,
      'Insufficient balance to cover the transaction fee.',
      originalError,
    );
  }
  if (txCode === 'tx_insufficient_fee') {
    return new StellarKitError(
      StellarErrorCode.INSUFFICIENT_FEE,
      'Transaction fee is too low for current network demand.',
      originalError,
    );
  }
  if (txCode === 'tx_too_late') {
    return new StellarKitError(
      StellarErrorCode.TX_EXPIRED,
      'Transaction timebounds have expired before submission.',
      originalError,
    );
  }
  if (txCode === 'tx_no_source_account') {
    return new StellarKitError(
      StellarErrorCode.NO_DESTINATION,
      'Source account does not exist on the Stellar network.',
      originalError,
    );
  }

  return null;
}

function mapSorobanErrorText(simText: string, originalError: unknown): StellarKitError {
  const lower = simText.toLowerCase();
  if (
    lower.includes('restorepreamble') ||
    lower.includes('restore') ||
    (lower.includes('archived') && lower.includes('entry')) ||
    (lower.includes('expired') && (lower.includes('ledger') || lower.includes('contract')))
  ) {
    return new StellarKitError(
      StellarErrorCode.RESTORE_REQUIRED,
      'Soroban contract data has expired and must be restored before invocation.',
      originalError,
    );
  }
  if (
    lower.includes('resource') ||
    lower.includes('budget') ||
    lower.includes('cpu limit') ||
    lower.includes('memory limit') ||
    lower.includes('instructions exceeded')
  ) {
    return new StellarKitError(
      StellarErrorCode.RESOURCE_EXHAUSTED,
      'Soroban execution exceeded compute or memory resource limits.',
      originalError,
    );
  }
  return new StellarKitError(
    StellarErrorCode.SIMULATION_FAILED,
    `Soroban simulation failed: ${simText}`,
    originalError,
  );
}

function isLikelySorobanPayload(obj: PotentialErrorObject): boolean {
  if (obj.simulation?.error || obj.result?.error) {
    return true;
  }
  if (typeof obj.error !== 'string') {
    return false;
  }
  // Soroban RPC simulation error responses contain fields like `id`, `latestLedger`, `events`,
  // or Soroban-specific terms in `error` (HostError, budget, restore, contract, vm, footprint).
  const record = obj as Record<string, unknown>;
  if ('latestLedger' in record || 'events' in record || 'minResourceFee' in record) {
    return true;
  }
  const lower = obj.error.toLowerCase();
  return (
    lower.includes('hosterror') ||
    lower.includes('soroban') ||
    lower.includes('contract') ||
    lower.includes('budget') ||
    lower.includes('resource') ||
    lower.includes('cpu limit') ||
    lower.includes('restore') ||
    lower.includes('footprint') ||
    lower.includes('scval') ||
    lower.includes('wasm')
  );
}

function mapMessageFallback(message: string, originalError: unknown): StellarKitError {
  const lower = message.toLowerCase();

  if (
    lower.includes('not installed') ||
    lower.includes('not available') ||
    lower.includes('extension is not')
  ) {
    return new StellarKitError(StellarErrorCode.WALLET_NOT_INSTALLED, message, originalError);
  }
  if (
    lower.includes('user rejected') ||
    lower.includes('user denied') ||
    lower.includes('user declined') ||
    lower.includes('rejected by the user') ||
    lower.includes('declined to sign')
  ) {
    return new StellarKitError(StellarErrorCode.USER_REJECTED, message, originalError);
  }
  if (
    lower.includes('restorepreamble') ||
    (lower.includes('restore') && (lower.includes('soroban') || lower.includes('contract')))
  ) {
    return new StellarKitError(
      StellarErrorCode.RESTORE_REQUIRED,
      'Soroban contract data has expired and must be restored before invocation.',
      originalError,
    );
  }
  if (
    lower.includes('resource limit') ||
    lower.includes('budget exceeded') ||
    lower.includes('exceeded compute')
  ) {
    return new StellarKitError(
      StellarErrorCode.RESOURCE_EXHAUSTED,
      'Soroban execution exceeded compute or memory resource limits.',
      originalError,
    );
  }
  if (
    lower.includes('simulation failed') ||
    lower.includes('hosterror') ||
    lower.includes('contract error')
  ) {
    return new StellarKitError(StellarErrorCode.SIMULATION_FAILED, message, originalError);
  }
  if (lower.includes('insufficient balance') || lower.includes('underfunded')) {
    return new StellarKitError(
      StellarErrorCode.INSUFFICIENT_BALANCE,
      'Insufficient balance to complete this operation.',
      originalError,
    );
  }
  if (lower.includes('no trust') || lower.includes('trustline not established')) {
    return new StellarKitError(
      StellarErrorCode.TRUSTLINE_NOT_ESTABLISHED,
      'Trustline not established for the asset.',
      originalError,
    );
  }
  if (lower.includes('bad auth') || lower.includes('tx_bad_auth')) {
    return new StellarKitError(
      StellarErrorCode.BAD_AUTH,
      'Transaction authorization failed. Check your signature.',
      originalError,
    );
  }
  if (lower.includes('bad sequence') || lower.includes('tx_bad_seq')) {
    return new StellarKitError(
      StellarErrorCode.BAD_SEQUENCE,
      'Transaction sequence number is invalid. Please refresh and try again.',
      originalError,
    );
  }
  if (lower.includes('timebound') && lower.includes('expired')) {
    return new StellarKitError(
      StellarErrorCode.TX_EXPIRED,
      'Transaction timebounds have expired before submission.',
      originalError,
    );
  }

  return new StellarKitError(StellarErrorCode.UNKNOWN_ERROR, message, originalError);
}

/**
 * Maps a raw Horizon, Soroban RPC, wallet, or Stellar SDK error to a typed `StellarKitError`
 * with a human-readable message and standard error code.
 */
export function mapStellarError(error: unknown): StellarKitError {
  if (error instanceof StellarKitError) {
    return error;
  }

  if (error === null || error === undefined) {
    return new StellarKitError(StellarErrorCode.UNKNOWN_ERROR, 'An unknown error occurred.', error);
  }

  if (typeof error === 'string') {
    const trimmed = error.trim();
    return trimmed
      ? mapMessageFallback(trimmed, error)
      : new StellarKitError(StellarErrorCode.UNKNOWN_ERROR, 'An unknown error occurred.', error);
  }

  if (!isObject(error)) {
    return new StellarKitError(
      StellarErrorCode.UNKNOWN_ERROR,
      String(error) || 'An unknown error occurred.',
      error,
    );
  }

  // 1. Check Soroban RPC SimulateTransactionRestoreResponse (`restorePreamble` object)
  if (error.restorePreamble != null || error.simulation?.restorePreamble != null) {
    return new StellarKitError(
      StellarErrorCode.RESTORE_REQUIRED,
      'Soroban contract data has expired and must be restored before invocation.',
      error,
    );
  }

  // 2. Check Soroban simulation error payloads (strictly distinguished from generic { error })
  if (isLikelySorobanPayload(error)) {
    const simError =
      (typeof error.simulation?.error === 'string' && error.simulation.error) ||
      (typeof error.result?.error === 'string' && error.result.error) ||
      (typeof error.error === 'string' && error.error);
    if (simError) {
      return mapSorobanErrorText(simError, error);
    }
  }

  // 3. Check Stellar SDK v17 TransactionFailedError (`getResultCodes()`)
  if (typeof error.getResultCodes === 'function') {
    const codes = error.getResultCodes();
    if (codes) {
      const mapped = mapResultCodes(codes, error);
      if (mapped) return mapped;
    }
  }

  // 4. Check HTTP 429/502/503/504, timeout/abort errors, and JSON-RPC 2.0 payloads
  const transportMapped = mapTransportOrRpcError(error);
  if (transportMapped) {
    return transportMapped;
  }

  // 5. Check Horizon HTTP response errors
  if (error.response?.data) {
    const data = error.response.data;
    if (data.extras?.result_codes) {
      const mapped = mapResultCodes(data.extras.result_codes, error);
      if (mapped) return mapped;
    }
    if (data.status === 400 && data.title === 'Transaction Malformed') {
      return new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        'The transaction is malformed and could not be processed.',
        error,
      );
    }
    if (typeof data.detail === 'string' && data.detail) {
      return mapMessageFallback(data.detail, error);
    }
  }

  // 5. Fallback to string message on Error / wallet rejection objects / `{ error: string }`
  const rawMessage =
    typeof error.message === 'string' && error.message
      ? error.message
      : typeof error.error === 'string' && error.error
        ? error.error
        : null;

  if (rawMessage) {
    return mapMessageFallback(rawMessage, error);
  }

  return new StellarKitError(StellarErrorCode.UNKNOWN_ERROR, 'An unknown error occurred.', error);
}
