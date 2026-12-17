import { parseSorobanContractError, type ParsedSorobanError } from './soroban-error';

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
  UNKNOWN_ERROR = 'UNKNOWN_ERROR',
}

export interface HorizonResultCodes {
  transaction?: string;
  operations?: string[];
}

export interface StellarKitErrorMeta {
  isRetryable?: boolean;
  resultCodes?: HorizonResultCodes;
  retryAfterMs?: number;
  suggestedAction?: string;
  sorobanError?: ParsedSorobanError;
}

export interface MappedError {
  code: StellarErrorCode;
  message: string;
  originalError: unknown;
  isRetryable: boolean;
  resultCodes?: HorizonResultCodes;
  retryAfterMs?: number;
  suggestedAction?: string;
  sorobanError?: ParsedSorobanError;
}

interface ErrorCodeDefaults {
  isRetryable: boolean;
  suggestedAction: string;
}

const ERROR_METADATA_DEFAULTS: Record<StellarErrorCode, ErrorCodeDefaults> = {
  [StellarErrorCode.INSUFFICIENT_BALANCE]: {
    isRetryable: false,
    suggestedAction: 'Add more funds to the source account and try again.',
  },
  [StellarErrorCode.TRUSTLINE_NOT_ESTABLISHED]: {
    isRetryable: false,
    suggestedAction: 'Establish a trustline for this asset before transacting.',
  },
  [StellarErrorCode.BAD_AUTH]: {
    isRetryable: false,
    suggestedAction: 'Verify the required signers and signature weights, then re-sign.',
  },
  [StellarErrorCode.TRANSACTION_MALFORMED]: {
    isRetryable: false,
    suggestedAction: 'Check the transaction XDR, operations, and parameters before rebuilding.',
  },
  [StellarErrorCode.BAD_SEQUENCE]: {
    isRetryable: true,
    suggestedAction: 'Reload the latest account sequence number and resubmit the transaction.',
  },
  [StellarErrorCode.INSUFFICIENT_FEE]: {
    isRetryable: true,
    suggestedAction: 'Increase the transaction fee to match current network demand and retry.',
  },
  [StellarErrorCode.TX_EXPIRED]: {
    isRetryable: true,
    suggestedAction: 'Rebuild the transaction with updated timebounds and resubmit.',
  },
  [StellarErrorCode.NO_DESTINATION]: {
    isRetryable: false,
    suggestedAction: 'Verify the destination address or create the account first.',
  },
  [StellarErrorCode.LINE_FULL]: {
    isRetryable: false,
    suggestedAction: 'Ask the recipient to raise their trustline limit or send a smaller amount.',
  },
  [StellarErrorCode.LOW_RESERVE]: {
    isRetryable: false,
    suggestedAction: 'Add more XLM to cover the minimum account reserve requirement.',
  },
  [StellarErrorCode.NOT_AUTHORIZED]: {
    isRetryable: false,
    suggestedAction: 'Request asset authorization from the issuer before transacting.',
  },
  [StellarErrorCode.WALLET_NOT_INSTALLED]: {
    isRetryable: false,
    suggestedAction: 'Install or enable the wallet extension and reconnect.',
  },
  [StellarErrorCode.USER_REJECTED]: {
    isRetryable: false,
    suggestedAction: 'Prompt the user again if they wish to approve the request.',
  },
  [StellarErrorCode.SIMULATION_FAILED]: {
    isRetryable: false,
    suggestedAction: 'Inspect the contract arguments and simulation error details before retrying.',
  },
  [StellarErrorCode.RESOURCE_EXHAUSTED]: {
    isRetryable: false,
    suggestedAction: 'Reduce contract computation or split the work into smaller invocations.',
  },
  [StellarErrorCode.RESTORE_REQUIRED]: {
    isRetryable: false,
    suggestedAction: 'Submit a RestoreFootprint transaction to restore archived contract state.',
  },
  [StellarErrorCode.TRANSACTION_TOO_LARGE]: {
    isRetryable: false,
    suggestedAction: 'Reduce the number of operations or payload size in the transaction.',
  },
  [StellarErrorCode.FOOTPRINT_LIMIT_EXCEEDED]: {
    isRetryable: false,
    suggestedAction: 'Reduce the ledger entries accessed by this contract invocation.',
  },
  [StellarErrorCode.SIGNING_TIMEOUT]: {
    isRetryable: true,
    suggestedAction: 'Retry signing and confirm the prompt in your wallet before it expires.',
  },
  [StellarErrorCode.SIGNING_IN_PROGRESS]: {
    isRetryable: true,
    suggestedAction: 'Wait for the active signing request to finish, then try again.',
  },
  [StellarErrorCode.UNKNOWN_ERROR]: {
    isRetryable: false,
    suggestedAction: 'Inspect the original error details and retry if the issue appears transient.',
  },
};

/**
 * Typed Error subclass returned and thrown by Astral Loom Kit helpers.
 * Preserves `instanceof Error`, stack traces, and structured Stellar error codes.
 */
export class StellarKitError extends Error implements MappedError {
  public readonly code: StellarErrorCode;
  public readonly originalError: unknown;
  public readonly isRetryable: boolean;
  public readonly resultCodes?: HorizonResultCodes;
  public readonly retryAfterMs?: number;
  public readonly suggestedAction?: string;
  public readonly sorobanError?: ParsedSorobanError;

  constructor(
    code: StellarErrorCode,
    message: string,
    originalError?: unknown,
    meta?: StellarKitErrorMeta,
  ) {
    super(message);
    this.name = 'StellarKitError';
    this.code = code;
    this.originalError = originalError;
    const defaults = ERROR_METADATA_DEFAULTS[code] ?? {
      isRetryable: false,
      suggestedAction: ERROR_METADATA_DEFAULTS[StellarErrorCode.UNKNOWN_ERROR].suggestedAction,
    };
    this.isRetryable = meta?.isRetryable ?? defaults.isRetryable;
    this.suggestedAction = meta?.suggestedAction ?? defaults.suggestedAction;
    if (meta?.resultCodes !== undefined) {
      this.resultCodes = meta.resultCodes;
    }
    if (meta?.retryAfterMs !== undefined) {
      this.retryAfterMs = meta.retryAfterMs;
    }
    if (meta?.sorobanError !== undefined) {
      this.sorobanError = meta.sorobanError;
    }
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

interface PotentialErrorObject {
  message?: unknown;
  error?: unknown;
  status?: unknown;
  code?: unknown;
  restorePreamble?: unknown;
  simulation?: { error?: unknown; restorePreamble?: unknown };
  result?: { error?: unknown };
  getResultCodes?: () => HorizonResultCodes | undefined;
  response?: {
    status?: number;
    headers?: Record<string, unknown>;
    data?: {
      status?: number;
      title?: string;
      detail?: string;
      extras?: {
        result_codes?: HorizonResultCodes;
      };
    };
  };
}

function isObject(value: unknown): value is PotentialErrorObject {
  return typeof value === 'object' && value !== null;
}

function parseRetryAfterMs(headers?: Record<string, unknown>): number | undefined {
  if (!headers) {
    return undefined;
  }
  const raw = headers['retry-after'] ?? headers['Retry-After'];
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return raw * 1000;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const seconds = Number(raw.trim());
    if (Number.isFinite(seconds) && seconds >= 0) {
      return seconds * 1000;
    }
    const parsedDate = Date.parse(raw.trim());
    if (!Number.isNaN(parsedDate)) {
      return Math.max(0, parsedDate - Date.now());
    }
  }
  return undefined;
}

function mapResultCodes(
  resultCodes: HorizonResultCodes,
  originalError: unknown,
): StellarKitError | null {
  const txCode = resultCodes.transaction;
  const opCodes = resultCodes.operations ?? [];
  const meta: StellarKitErrorMeta = { resultCodes };

  // Operation-level codes take priority when specific
  if (opCodes.includes('op_underfunded')) {
    return new StellarKitError(
      StellarErrorCode.INSUFFICIENT_BALANCE,
      'Insufficient balance to complete this operation.',
      originalError,
      meta,
    );
  }
  if (opCodes.includes('op_no_trust') || opCodes.includes('op_src_no_trust')) {
    return new StellarKitError(
      StellarErrorCode.TRUSTLINE_NOT_ESTABLISHED,
      'Trustline not established for the asset.',
      originalError,
      meta,
    );
  }
  if (opCodes.includes('op_no_destination')) {
    return new StellarKitError(
      StellarErrorCode.NO_DESTINATION,
      'Destination account does not exist on the Stellar network.',
      originalError,
      meta,
    );
  }
  if (opCodes.includes('op_line_full')) {
    return new StellarKitError(
      StellarErrorCode.LINE_FULL,
      'Destination trustline limit would be exceeded by this payment.',
      originalError,
      meta,
    );
  }
  if (opCodes.includes('op_low_reserve')) {
    return new StellarKitError(
      StellarErrorCode.LOW_RESERVE,
      'Account does not have enough XLM to meet the minimum reserve requirement.',
      originalError,
      meta,
    );
  }
  if (opCodes.includes('op_not_authorized') || opCodes.includes('op_src_not_authorized')) {
    return new StellarKitError(
      StellarErrorCode.NOT_AUTHORIZED,
      'Account is not authorized to hold or transact this asset.',
      originalError,
      meta,
    );
  }

  // Transaction-level codes
  if (txCode === 'tx_bad_seq') {
    return new StellarKitError(
      StellarErrorCode.BAD_SEQUENCE,
      'Transaction sequence number is invalid. Please refresh and try again.',
      originalError,
      meta,
    );
  }
  if (txCode === 'tx_bad_auth' || txCode === 'tx_bad_auth_extra') {
    return new StellarKitError(
      StellarErrorCode.BAD_AUTH,
      'Transaction authorization failed. Check your signature.',
      originalError,
      meta,
    );
  }
  if (txCode === 'tx_insufficient_balance') {
    return new StellarKitError(
      StellarErrorCode.INSUFFICIENT_BALANCE,
      'Insufficient balance to cover the transaction fee.',
      originalError,
      meta,
    );
  }
  if (txCode === 'tx_insufficient_fee') {
    return new StellarKitError(
      StellarErrorCode.INSUFFICIENT_FEE,
      'Transaction fee is too low for current network demand.',
      originalError,
      meta,
    );
  }
  if (txCode === 'tx_too_late') {
    return new StellarKitError(
      StellarErrorCode.TX_EXPIRED,
      'Transaction timebounds have expired before submission.',
      originalError,
      meta,
    );
  }
  if (txCode === 'tx_no_source_account') {
    return new StellarKitError(
      StellarErrorCode.NO_DESTINATION,
      'Source account does not exist on the Stellar network.',
      originalError,
      meta,
    );
  }

  return null;
}

function mapSorobanErrorText(simText: string, originalError: unknown): StellarKitError {
  const sorobanError = parseSorobanContractError(simText) ?? undefined;
  const meta: StellarKitErrorMeta | undefined = sorobanError ? { sorobanError } : undefined;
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
      meta,
    );
  }
  if (
    sorobanError?.category === 'Budget' ||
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
      meta,
    );
  }
  return new StellarKitError(
    StellarErrorCode.SIMULATION_FAILED,
    `Soroban simulation failed: ${simText}`,
    originalError,
    meta,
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
  const sorobanError = parseSorobanContractError(message) ?? undefined;
  const sorobanMeta: StellarKitErrorMeta | undefined = sorobanError ? { sorobanError } : undefined;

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
      sorobanMeta,
    );
  }
  if (
    sorobanError?.category === 'Budget' ||
    lower.includes('resource limit') ||
    lower.includes('budget exceeded') ||
    lower.includes('exceeded compute')
  ) {
    return new StellarKitError(
      StellarErrorCode.RESOURCE_EXHAUSTED,
      'Soroban execution exceeded compute or memory resource limits.',
      originalError,
      sorobanMeta,
    );
  }
  if (
    sorobanError !== undefined ||
    lower.includes('simulation failed') ||
    lower.includes('hosterror') ||
    lower.includes('contract error')
  ) {
    return new StellarKitError(
      StellarErrorCode.SIMULATION_FAILED,
      message,
      originalError,
      sorobanMeta,
    );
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
  if (
    lower.includes('rate limit') ||
    lower.includes('too many requests') ||
    lower.includes('gateway timeout') ||
    lower.includes('service unavailable') ||
    lower.includes('etimedout') ||
    lower.includes('econnreset')
  ) {
    return new StellarKitError(StellarErrorCode.UNKNOWN_ERROR, message, originalError, {
      isRetryable: true,
      suggestedAction: 'Wait briefly and retry the request.',
    });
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

  // 4. Check Horizon HTTP response errors
  const httpStatus = error.response?.data?.status ?? error.response?.status;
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
  }

  if (httpStatus === 429 || httpStatus === 503 || httpStatus === 504) {
    const retryAfterMs = parseRetryAfterMs(error.response?.headers);
    const detail =
      (typeof error.response?.data?.detail === 'string' && error.response.data.detail) ||
      (typeof error.response?.data?.title === 'string' && error.response.data.title) ||
      (typeof error.message === 'string' && error.message) ||
      `Horizon request failed with HTTP ${httpStatus}.`;
    return new StellarKitError(StellarErrorCode.UNKNOWN_ERROR, detail, error, {
      isRetryable: true,
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
      suggestedAction:
        httpStatus === 429
          ? 'Rate limit reached. Wait before retrying the request.'
          : 'The Stellar network endpoint is temporarily unavailable. Retry shortly.',
    });
  }

  if (typeof error.response?.data?.detail === 'string' && error.response.data.detail) {
    return mapMessageFallback(error.response.data.detail, error);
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
