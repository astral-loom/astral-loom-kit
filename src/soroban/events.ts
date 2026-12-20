import { StrKey, nativeToScVal, scValToNative, rpc, xdr } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { createSorobanServer, type NetworkName } from '../network';

export type ContractEventType = 'contract' | 'system' | 'diagnostic';

export type TopicInput = xdr.ScVal | string | number | bigint | boolean;

export interface DecodedContractEvent {
  id: string;
  type: string;
  ledger: number;
  ledgerClosedAt: string;
  transactionIndex: number;
  operationIndex: number;
  txHash: string;
  contractId?: string;
  /** Decoded topics. */
  topic: unknown[];
  /** Decoded event value. */
  value: unknown;
  /** Raw XDR topics preserved alongside decoded values. */
  rawTopic: xdr.ScVal[];
  /** Raw XDR value preserved alongside decoded values. */
  rawValue: xdr.ScVal;
  /** Raw RPC event response. */
  raw: rpc.Api.EventResponse;
}

export interface GetContractEventsParams {
  network: NetworkName;
  startLedger?: number;
  cursor?: string;
  contractIds?: string[];
  topics?: TopicInput[][];
  type?: ContractEventType;
  limit?: number;
  rpcUrl?: string;
  server?: rpc.Server;
}

export interface ContractEventsPage {
  events: DecodedContractEvent[];
  latestLedger: number;
  cursor: string | undefined;
  hasMore: boolean;
  fetchNextPage: () => Promise<ContractEventsPage>;
}

export interface SubscribeContractEventsOptions {
  /** Stellar network to poll for contract events. */
  network: NetworkName;
  /** Optional contract IDs to filter events by. Ignored when `filters` is provided. */
  contractIds?: string[] | undefined;
  /** Optional raw Soroban RPC event filters. */
  filters?: rpc.Api.EventFilter[] | undefined;
  /** Ledger to start reading from when no `cursor` is supplied. Defaults to the latest ledger. */
  startLedger?: number | undefined;
  /** Pagination cursor to resume from. Takes precedence over `startLedger`. */
  cursor?: string | undefined;
  /** Maximum number of events to request per poll. Defaults to 100. */
  limit?: number | undefined;
  /** Delay between polls in milliseconds. Defaults to 1500ms. */
  pollIntervalMs?: number | undefined;
  /** Maximum backoff delay in milliseconds after poll failures. Defaults to 30000ms. */
  maxBackoffMs?: number | undefined;
  /** Maximum number of recently seen event IDs kept for deduplication. Defaults to 1000. */
  maxSeenEvents?: number | undefined;
  /** Optional custom Soroban RPC URL override. */
  rpcUrl?: string | undefined;
  /** Optional pre-configured Soroban RPC server. */
  server?: rpc.Server | undefined;
  /** Optional abort signal that stops the subscription. */
  signal?: AbortSignal;
  /** Called for each decoded event. */
  onEvent?: (event: DecodedContractEvent) => void;
  /** Called with a mapped `StellarKitError` when a poll or decode fails. */
  onError?: (error: StellarKitError) => void;
}

export interface ContractEventsSubscription {
  /** Stops polling and releases timers and abort listeners. */
  unsubscribe(): void;
  /** Stops polling while keeping the current cursor position. */
  pause(): void;
  /** Restarts polling from the preserved cursor position. */
  resume(): void;
  /** Whether polling is currently paused. */
  isPaused(): boolean;
  /** Whether the subscription is active and not paused. */
  isListening(): boolean;
  /** Returns the latest cursor used for pagination, if any. */
  getCursor(): string | undefined;
}

export type PollContractEventsOptions = Omit<
  SubscribeContractEventsOptions,
  'onEvent' | 'onError' | 'signal'
> & {
  signal?: AbortSignal;
  onError?: (error: StellarKitError) => void;
};

function decodeContractId(contractId: unknown): string | undefined {
  if (!contractId) {
    return undefined;
  }
  if (typeof contractId === 'string') {
    return contractId;
  }
  const candidate = contractId as { contractId?: () => string; toString?: () => string };
  if (typeof candidate.contractId === 'function') {
    return candidate.contractId();
  }
  if (typeof candidate.toString === 'function') {
    return candidate.toString();
  }
  return undefined;
}

/**
 * Decodes a Soroban RPC event response into native JavaScript topics and value
 * while preserving the raw XDR values.
 */
export function decodeContractEvent(event: rpc.Api.EventResponse): DecodedContractEvent {
  try {
    const rawTopic = event.topic ?? [];
    const contractId = decodeContractId(event.contractId);
    return {
      id: event.id,
      type: event.type,
      ledger: event.ledger,
      ledgerClosedAt: event.ledgerClosedAt,
      transactionIndex: event.transactionIndex,
      operationIndex: event.operationIndex,
      txHash: event.txHash,
      ...(contractId !== undefined ? { contractId } : {}),
      topic: rawTopic.map((entry) => scValToNative(entry)),
      value: scValToNative(event.value),
      rawTopic,
      rawValue: event.value,
      raw: event,
    };
  } catch (error) {
    throw mapStellarError(error);
  }
}

function validateContractId(contractId: string): void {
  if (typeof contractId !== 'string' || !StrKey.isValidContract(contractId)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `Invalid Soroban contract ID: ${String(contractId)}`,
    );
  }
}

function encodeTopic(topic: TopicInput): string {
  if (xdr.ScVal.is(topic)) {
    return topic.toXDR('base64');
  }
  if (typeof topic === 'string') {
    if (topic.startsWith('AAAA')) {
      try {
        return xdr.ScVal.fromXDR(topic, 'base64').toXDR('base64');
      } catch {
        // Fall through and encode the string as a symbol.
      }
    }
    return nativeToScVal(topic, { type: 'symbol' }).toXDR('base64');
  }
  return nativeToScVal(topic).toXDR('base64');
}

function buildEventFilters(params: GetContractEventsParams): rpc.Api.EventFilter[] {
  if (params.contractIds) {
    for (const contractId of params.contractIds) {
      validateContractId(contractId);
    }
  }
  if (params.type !== undefined && !['contract', 'system', 'diagnostic'].includes(params.type)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `Invalid contract event type: ${String(params.type)}`,
    );
  }
  const hasFilters =
    params.type !== undefined ||
    (params.contractIds !== undefined && params.contractIds.length > 0) ||
    (params.topics !== undefined && params.topics.length > 0);
  if (!hasFilters) {
    return [{}];
  }
  const filter: rpc.Api.EventFilter = {
    type: (params.type ?? 'contract') as rpc.Api.EventFilter['type'],
    ...(params.contractIds && params.contractIds.length > 0
      ? { contractIds: params.contractIds }
      : {}),
    ...(params.topics && params.topics.length > 0
      ? { topics: params.topics.map((topicPath) => topicPath.map(encodeTopic)) }
      : {}),
  } as rpc.Api.EventFilter;
  return [filter];
}

function validateEventQuery(params: {
  limit?: number | undefined;
  startLedger?: number | undefined;
  cursor?: string | undefined;
}): void {
  if (params.limit !== undefined && (!Number.isInteger(params.limit) || params.limit < 1)) {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'limit must be a positive integer.');
  }
  if (
    params.startLedger !== undefined &&
    (!Number.isInteger(params.startLedger) || params.startLedger < 1)
  ) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'startLedger must be a positive integer.',
    );
  }
  if (params.cursor !== undefined && (typeof params.cursor !== 'string' || !params.cursor.trim())) {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'cursor must be a non-empty string.');
  }
}

/**
 * Fetches and decodes Soroban contract events with cursor pagination.
 */
export async function getContractEvents(
  params: GetContractEventsParams,
): Promise<ContractEventsPage> {
  try {
    validateEventQuery(params);
    const filters = buildEventFilters(params);
    const limit = params.limit ?? 100;
    const server = params.server ?? createSorobanServer(params.network, params.rpcUrl);
    return await fetchContractEventsPage(server, filters, limit, params.cursor, params.startLedger);
  } catch (error) {
    throw mapStellarError(error);
  }
}

async function fetchContractEventsPage(
  server: rpc.Server,
  filters: rpc.Api.EventFilter[],
  limit: number,
  cursor: string | undefined,
  startLedger: number | undefined,
): Promise<ContractEventsPage> {
  try {
    let response: rpc.Api.GetEventsResponse;
    if (cursor) {
      response = await server.getEvents({ filters, cursor, limit });
    } else {
      let resolvedStartLedger = startLedger;
      if (resolvedStartLedger === undefined) {
        const latest = await server.getLatestLedger();
        resolvedStartLedger = latest.sequence;
      }
      response = await server.getEvents({ filters, startLedger: resolvedStartLedger, limit });
    }

    const events = (response.events ?? []).map(decodeContractEvent);
    const latestLedger = response.latestLedger ?? startLedger ?? 0;
    const nextCursor = response.cursor || events[events.length - 1]?.id;
    const hasMore = events.length >= limit && Boolean(nextCursor);
    const nextStartLedger = nextCursor ? undefined : latestLedger + 1;

    return {
      events,
      latestLedger,
      cursor: nextCursor,
      hasMore,
      fetchNextPage: () =>
        fetchContractEventsPage(server, filters, limit, nextCursor, nextStartLedger),
    };
  } catch (error) {
    throw mapStellarError(error);
  }
}

function resolveEventFilters(options: SubscribeContractEventsOptions): rpc.Api.EventFilter[] {
  if (options.filters && options.filters.length > 0) {
    return options.filters;
  }
  if (options.contractIds && options.contractIds.length > 0) {
    for (const contractId of options.contractIds) {
      validateContractId(contractId);
    }
    return [{ type: 'contract', contractIds: options.contractIds }];
  }
  return [{}];
}

function validateSubscriptionOptions(options: SubscribeContractEventsOptions): void {
  validateEventQuery(options);
  if (
    options.pollIntervalMs !== undefined &&
    (!Number.isFinite(options.pollIntervalMs) || options.pollIntervalMs <= 0)
  ) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'pollIntervalMs must be a positive finite number.',
    );
  }
  if (
    options.maxBackoffMs !== undefined &&
    (!Number.isFinite(options.maxBackoffMs) || options.maxBackoffMs <= 0)
  ) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'maxBackoffMs must be a positive finite number.',
    );
  }
  if (
    options.maxSeenEvents !== undefined &&
    (!Number.isInteger(options.maxSeenEvents) || options.maxSeenEvents < 1)
  ) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'maxSeenEvents must be a positive integer.',
    );
  }
}

function createSeenTracker(maxSeenEvents: number): (id: string) => boolean {
  const seen = new Set<string>();
  return (id: string): boolean => {
    if (seen.has(id)) {
      return false;
    }
    seen.add(id);
    if (seen.size > maxSeenEvents) {
      const oldest = seen.values().next().value;
      if (oldest !== undefined) {
        seen.delete(oldest);
      }
    }
    return true;
  };
}

function computeBackoffDelay(
  pollIntervalMs: number,
  maxBackoffMs: number,
  consecutiveFailures: number,
): number {
  if (consecutiveFailures <= 0) {
    return pollIntervalMs;
  }
  return Math.min(maxBackoffMs, pollIntervalMs * Math.pow(2, consecutiveFailures - 1));
}

interface PollCursorState {
  cursor?: string | undefined;
  startLedger?: number | undefined;
}

async function fetchNextPoll(
  server: rpc.Server,
  filters: rpc.Api.EventFilter[],
  limit: number,
  state: PollCursorState,
): Promise<rpc.Api.GetEventsResponse> {
  if (state.cursor) {
    return server.getEvents({ filters, cursor: state.cursor, limit });
  }
  if (state.startLedger === undefined) {
    const latest = await server.getLatestLedger();
    state.startLedger = latest.sequence;
  }
  return server.getEvents({ filters, startLedger: state.startLedger, limit });
}

function advanceCursorState(state: PollCursorState, response: rpc.Api.GetEventsResponse): void {
  if (response.cursor) {
    state.cursor = response.cursor;
  } else if (typeof response.latestLedger === 'number') {
    state.startLedger = response.latestLedger + 1;
  }
}

/**
 * Polls Soroban RPC `getEvents` for contract events and pushes decoded events to `onEvent`.
 * Deduplicates events by ID across polls, applies exponential backoff on errors, supports
 * pause/resume without losing the pagination cursor, and cleans up all timers and listeners
 * when unsubscribed.
 */
export function subscribeContractEvents(
  options: SubscribeContractEventsOptions,
): ContractEventsSubscription {
  validateSubscriptionOptions(options);

  const { network, server, rpcUrl, signal, onEvent, onError, limit = 100 } = options;
  const pollIntervalMs = options.pollIntervalMs ?? 1500;
  const maxBackoffMs = options.maxBackoffMs ?? 30000;
  const rememberEvent = createSeenTracker(options.maxSeenEvents ?? 1000);
  const filters = resolveEventFilters(options);

  let stopped = false;
  let paused = false;
  let inFlight = false;
  let consecutiveFailures = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const state: PollCursorState = { cursor: options.cursor, startLedger: options.startLedger };
  let sorobanServer: rpc.Server | undefined = server;

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const schedule = (): void => {
    if (stopped || paused || inFlight || timer !== null) {
      return;
    }
    const delay = computeBackoffDelay(pollIntervalMs, maxBackoffMs, consecutiveFailures);
    timer = setTimeout(() => {
      timer = null;
      void poll();
    }, delay);
  };

  const poll = async (): Promise<void> => {
    if (stopped || paused || inFlight) {
      return;
    }
    inFlight = true;
    try {
      if (!sorobanServer) {
        sorobanServer = createSorobanServer(network, rpcUrl);
      }

      const response = await fetchNextPoll(sorobanServer, filters, limit, state);
      if (stopped) {
        return;
      }
      consecutiveFailures = 0;
      advanceCursorState(state, response);

      for (const rawEvent of response.events ?? []) {
        if (stopped) {
          break;
        }
        try {
          const decoded = decodeContractEvent(rawEvent);
          if (rememberEvent(decoded.id)) {
            onEvent?.(decoded);
          }
        } catch (error) {
          onError?.(mapStellarError(error));
        }
      }
    } catch (error) {
      consecutiveFailures += 1;
      if (!stopped) {
        onError?.(mapStellarError(error));
      }
    } finally {
      inFlight = false;
      schedule();
    }
  };

  const unsubscribe = (): void => {
    stopped = true;
    clearTimer();
    signal?.removeEventListener('abort', unsubscribe);
  };

  const pause = (): void => {
    if (stopped) {
      return;
    }
    paused = true;
    clearTimer();
  };

  const resume = (): void => {
    if (stopped || !paused) {
      return;
    }
    paused = false;
    schedule();
  };

  if (signal?.aborted) {
    stopped = true;
  } else {
    signal?.addEventListener('abort', unsubscribe, { once: true });
    void poll();
  }

  return {
    unsubscribe,
    pause,
    resume,
    isPaused: () => paused,
    isListening: () => !stopped && !paused,
    getCursor: () => state.cursor,
  };
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onAbort = (): void => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      signal?.removeEventListener('abort', onAbort);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => {
      timer = null;
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
  });
}

/**
 * Polls Soroban RPC `getEvents` and yields only unseen events as an async iterable.
 * Advances cursors automatically, retries transient failures with exponential backoff,
 * and stops immediately when `signal` aborts.
 */
export function pollContractEvents(
  options: PollContractEventsOptions,
): AsyncGenerator<DecodedContractEvent[], void, unknown> {
  validateSubscriptionOptions(options);
  return pollContractEventsGenerator(options);
}

async function* pollContractEventsGenerator(
  options: PollContractEventsOptions,
): AsyncGenerator<DecodedContractEvent[], void, unknown> {
  const { network, server, rpcUrl, signal, onError, limit = 100 } = options;
  const pollIntervalMs = options.pollIntervalMs ?? 1500;
  const maxBackoffMs = options.maxBackoffMs ?? 30000;
  const rememberEvent = createSeenTracker(options.maxSeenEvents ?? 1000);
  const filters = resolveEventFilters(options);
  const state: PollCursorState = { cursor: options.cursor, startLedger: options.startLedger };
  let consecutiveFailures = 0;
  let sorobanServer: rpc.Server | undefined = server;

  while (!signal?.aborted) {
    try {
      if (!sorobanServer) {
        sorobanServer = createSorobanServer(network, rpcUrl);
      }
      const response = await fetchNextPoll(sorobanServer, filters, limit, state);
      if (signal?.aborted) {
        break;
      }
      consecutiveFailures = 0;
      advanceCursorState(state, response);
      const unseen: DecodedContractEvent[] = [];
      for (const rawEvent of response.events ?? []) {
        try {
          const decoded = decodeContractEvent(rawEvent);
          if (rememberEvent(decoded.id)) {
            unseen.push(decoded);
          }
        } catch (error) {
          onError?.(mapStellarError(error));
        }
      }
      yield unseen;
      if (signal?.aborted) {
        break;
      }
      await sleepWithAbort(pollIntervalMs, signal);
    } catch (error) {
      if (signal?.aborted) {
        break;
      }
      consecutiveFailures += 1;
      onError?.(mapStellarError(error));
      const delay = computeBackoffDelay(pollIntervalMs, maxBackoffMs, consecutiveFailures);
      await sleepWithAbort(delay, signal);
    }
  }
}

// Re-export the server type reference so the module keeps its direct type dependency.
export type SorobanServer = rpc.Server;
