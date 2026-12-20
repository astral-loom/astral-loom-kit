import { Horizon, StrKey } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { NetworkName, switchNetwork } from '../network';

const DEFAULT_MAX_RECONNECT_ATTEMPTS = 10;
const DEFAULT_BASE_RECONNECT_DELAY_MS = 1000;
const DEFAULT_MAX_RECONNECT_DELAY_MS = 30_000;

/**
 * Calculates the reconnect delay for a stream attempt: capped exponential backoff
 * with optional equal jitter from `random` in the range [0, 1).
 */
export function calculateReconnectDelay(
  attempt: number,
  baseReconnectDelayMs: number,
  maxReconnectDelayMs: number,
  random?: () => number,
): number {
  if (!Number.isInteger(attempt) || attempt < 0) {
    throw new RangeError('attempt must be a non-negative integer');
  }
  if (!Number.isFinite(baseReconnectDelayMs) || baseReconnectDelayMs < 0) {
    throw new RangeError('baseReconnectDelayMs must be a finite non-negative number');
  }
  if (!Number.isFinite(maxReconnectDelayMs) || maxReconnectDelayMs < 0) {
    throw new RangeError('maxReconnectDelayMs must be a finite non-negative number');
  }
  const exponential = Math.min(baseReconnectDelayMs * Math.pow(2, attempt), maxReconnectDelayMs);
  if (!random) {
    return exponential;
  }
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1) {
    throw new RangeError('random must return a number in [0, 1)');
  }
  return Math.round(exponential * (0.5 + 0.5 * value));
}

export interface HorizonPaymentRecord {
  id: string;
  paging_token: string;
  type: string;
  created_at: string;
  transaction_hash: string;
  from?: string;
  to?: string;
  amount?: string;
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
  [key: string]: unknown;
}

export interface HorizonLedgerRecord {
  id?: string;
  paging_token?: string;
  sequence: number;
  hash: string;
  closed_at: string;
  successful_transaction_count: number;
  failed_transaction_count: number;
  operation_count: number;
  base_fee_in_stroops: number;
  protocol_version: number;
  [key: string]: unknown;
}

export interface NormalizedLedger {
  sequence: number;
  hash: string;
  closedAt: string;
  successfulTxCount: number;
  failedTxCount: number;
  operationCount: number;
  baseFeeInStroops: number;
  protocolVersion: number;
}

export interface StreamCallbacks<TRecord> {
  onmessage: (record: TRecord) => void;
  onerror: (error: unknown) => void;
}

export interface StreamBuilderLike<TRecord> {
  cursor: (cursor: string) => StreamBuilderLike<TRecord>;
  stream: (options: StreamCallbacks<TRecord>) => () => void;
}

export interface AccountPaymentsStreamBuilderLike<TRecord> {
  forAccount: (publicKey: string) => StreamBuilderLike<TRecord>;
}

export interface HorizonStreamServerLike {
  payments: () => AccountPaymentsStreamBuilderLike<HorizonPaymentRecord>;
  ledgers: () => StreamBuilderLike<HorizonLedgerRecord>;
}

export interface BaseStreamOptions {
  network: NetworkName;
  cursor?: string;
  onError?: (error: StellarKitError) => void;
  signal?: AbortSignal;
  maxReconnectAttempts?: number;
  baseReconnectDelayMs?: number;
  maxReconnectDelayMs?: number;
  random?: () => number;
  server?: Horizon.Server | HorizonStreamServerLike;
}

export interface StreamAccountPaymentsOptions extends BaseStreamOptions {
  publicKey: string;
  onPayment: (payment: HorizonPaymentRecord) => void;
}

export interface StreamLedgersOptions extends BaseStreamOptions {
  onLedger: (ledger: NormalizedLedger) => void;
}

interface ResilientStreamConfig<TRecord> {
  cursor?: string | undefined;
  signal?: AbortSignal | undefined;
  maxReconnectAttempts?: number | undefined;
  baseReconnectDelayMs?: number | undefined;
  maxReconnectDelayMs?: number | undefined;
  random?: (() => number) | undefined;
  onRecord: (record: TRecord) => void;
  onError?: ((error: StellarKitError) => void) | undefined;
  openStream: (cursor: string, callbacks: StreamCallbacks<TRecord>) => () => void;
  getPagingToken: (record: TRecord) => string | undefined;
}

function createResilientStream<TRecord>(config: ResilientStreamConfig<TRecord>): () => void {
  const {
    cursor,
    signal,
    maxReconnectAttempts = DEFAULT_MAX_RECONNECT_ATTEMPTS,
    baseReconnectDelayMs = DEFAULT_BASE_RECONNECT_DELAY_MS,
    maxReconnectDelayMs = DEFAULT_MAX_RECONNECT_DELAY_MS,
    random,
    onRecord,
    onError,
    openStream,
    getPagingToken,
  } = config;

  if (signal?.aborted) {
    return () => {};
  }

  let closed = false;
  let currentCursor = cursor ?? 'now';
  let lastSeenToken: string | undefined;
  let reconnectAttempts = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let closeCurrentStream: (() => void) | null = null;

  const clearReconnectTimer = () => {
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const teardownCurrentStream = () => {
    if (closeCurrentStream) {
      const closeFn = closeCurrentStream;
      closeCurrentStream = null;
      closeFn();
    }
  };

  const unsubscribe = () => {
    if (closed) {
      return;
    }
    closed = true;
    clearReconnectTimer();
    try {
      teardownCurrentStream();
    } finally {
      // A failing transport close must not retain the caller's AbortSignal listener.
      signal?.removeEventListener('abort', handleAbort);
    }
  };

  const handleAbort = () => {
    unsubscribe();
  };

  signal?.addEventListener('abort', handleAbort, { once: true });

  const scheduleReconnect = () => {
    if (closed || reconnectAttempts >= maxReconnectAttempts) {
      return;
    }
    const delay = calculateReconnectDelay(
      reconnectAttempts,
      baseReconnectDelayMs,
      maxReconnectDelayMs,
      random,
    );
    reconnectAttempts += 1;
    clearReconnectTimer();
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!closed) {
        connect();
      }
    }, delay);
  };

  const connect = () => {
    if (closed) {
      return;
    }
    teardownCurrentStream();
    try {
      closeCurrentStream = openStream(currentCursor, {
        onmessage: (record: TRecord) => {
          if (closed) {
            return;
          }
          reconnectAttempts = 0;
          const token = getPagingToken(record);
          if (token !== undefined) {
            if (token === lastSeenToken) {
              return;
            }
            lastSeenToken = token;
            currentCursor = token;
          }
          onRecord(record);
        },
        onerror: (err: unknown) => {
          if (closed) {
            return;
          }
          teardownCurrentStream();
          onError?.(mapStellarError(err));
          scheduleReconnect();
        },
      });
    } catch (err) {
      if (closed) {
        return;
      }
      onError?.(mapStellarError(err));
      scheduleReconnect();
    }
  };

  connect();

  return unsubscribe;
}

function resolveHorizonServer(
  network: NetworkName,
  server?: Horizon.Server | HorizonStreamServerLike,
): HorizonStreamServerLike {
  if (server) {
    return server as HorizonStreamServerLike;
  }
  try {
    return switchNetwork(network) as unknown as HorizonStreamServerLike;
  } catch (err) {
    throw mapStellarError(err);
  }
}

/**
 * Streams Horizon account payments with cursor resumption, capped exponential backoff
 * reconnection, and AbortSignal / unsubscribe teardown.
 */
export function streamAccountPayments(options: StreamAccountPaymentsOptions): () => void {
  const {
    publicKey,
    network,
    cursor,
    onPayment,
    onError,
    signal,
    maxReconnectAttempts,
    baseReconnectDelayMs,
    maxReconnectDelayMs,
    random,
    server,
  } = options;

  if (!StrKey.isValidEd25519PublicKey(publicKey)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid Stellar public key: ${publicKey}`,
    );
  }

  const horizonServer = resolveHorizonServer(network, server);

  return createResilientStream<HorizonPaymentRecord>({
    cursor,
    signal,
    maxReconnectAttempts,
    baseReconnectDelayMs,
    maxReconnectDelayMs,
    random,
    onRecord: onPayment,
    onError,
    getPagingToken: (record) =>
      typeof record.paging_token === 'string' && record.paging_token.length > 0
        ? record.paging_token
        : undefined,
    openStream: (activeCursor, callbacks) =>
      horizonServer.payments().forAccount(publicKey).cursor(activeCursor).stream(callbacks),
  });
}

function normalizeLedgerRecord(record: HorizonLedgerRecord): NormalizedLedger {
  return {
    sequence: Number(record.sequence),
    hash: String(record.hash),
    closedAt: String(record.closed_at),
    successfulTxCount: Number(record.successful_transaction_count),
    failedTxCount: Number(record.failed_transaction_count),
    operationCount: Number(record.operation_count),
    baseFeeInStroops: Number(record.base_fee_in_stroops),
    protocolVersion: Number(record.protocol_version),
  };
}

/**
 * Streams Horizon ledger closes with normalized typed records, automatic cursor-resuming
 * reconnection, and AbortSignal / unsubscribe teardown.
 */
export function streamLedgers(options: StreamLedgersOptions): () => void {
  const {
    network,
    cursor,
    onLedger,
    onError,
    signal,
    maxReconnectAttempts,
    baseReconnectDelayMs,
    maxReconnectDelayMs,
    random,
    server,
  } = options;

  const horizonServer = resolveHorizonServer(network, server);

  return createResilientStream<HorizonLedgerRecord>({
    cursor,
    signal,
    maxReconnectAttempts,
    baseReconnectDelayMs,
    maxReconnectDelayMs,
    random,
    onRecord: (record) => onLedger(normalizeLedgerRecord(record)),
    onError,
    getPagingToken: (record) =>
      typeof record.paging_token === 'string' && record.paging_token.length > 0
        ? record.paging_token
        : undefined,
    openStream: (activeCursor, callbacks) =>
      horizonServer.ledgers().cursor(activeCursor).stream(callbacks),
  });
}
