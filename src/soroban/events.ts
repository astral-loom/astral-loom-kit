import { rpc, scValToNative } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { createSorobanServer, type NetworkName } from '../network';

export interface DecodedContractEvent {
  id: string;
  type: string;
  ledger: number;
  ledgerClosedAt: string;
  transactionIndex: number;
  operationIndex: number;
  txHash: string;
  contractId?: string;
  topic: unknown[];
  value: unknown;
  raw: rpc.Api.EventResponse;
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

/**
 * Decodes a Soroban RPC event response into native JavaScript topics and value.
 */
export function decodeContractEvent(event: rpc.Api.EventResponse): DecodedContractEvent {
  try {
    return {
      id: event.id,
      type: event.type,
      ledger: event.ledger,
      ledgerClosedAt: event.ledgerClosedAt,
      transactionIndex: event.transactionIndex,
      operationIndex: event.operationIndex,
      txHash: event.txHash,
      ...(event.contractId
        ? {
            contractId:
              typeof event.contractId === 'string'
                ? event.contractId
                : event.contractId.contractId(),
          }
        : {}),
      topic: (event.topic ?? []).map((entry) => scValToNative(entry)),
      value: scValToNative(event.value),
      raw: event,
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
    return [{ type: 'contract', contractIds: options.contractIds }];
  }
  return [{}];
}

function validateSubscriptionOptions(options: SubscribeContractEventsOptions): void {
  if (
    options.pollIntervalMs !== undefined &&
    (!Number.isFinite(options.pollIntervalMs) || options.pollIntervalMs <= 0)
  ) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'pollIntervalMs must be a positive finite number.',
    );
  }
  if (options.limit !== undefined && (!Number.isInteger(options.limit) || options.limit < 1)) {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'limit must be a positive integer.');
  }
  if (
    options.startLedger !== undefined &&
    (!Number.isInteger(options.startLedger) || options.startLedger < 1)
  ) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'startLedger must be a positive integer.',
    );
  }
}

/**
 * Polls Soroban RPC `getEvents` for contract events and pushes decoded events to `onEvent`.
 * Supports pause/resume without losing the pagination cursor and cleans up all timers
 * and listeners when unsubscribed.
 */
export function subscribeContractEvents(
  options: SubscribeContractEventsOptions,
): ContractEventsSubscription {
  validateSubscriptionOptions(options);

  const { network, server, rpcUrl, signal, onEvent, onError, limit = 100 } = options;
  const pollIntervalMs = options.pollIntervalMs ?? 1500;
  const filters = resolveEventFilters(options);

  let stopped = false;
  let paused = false;
  let inFlight = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let currentCursor = options.cursor;
  let resolvedStartLedger = options.startLedger;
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
    timer = setTimeout(() => {
      timer = null;
      void poll();
    }, pollIntervalMs);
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

      let response: rpc.Api.GetEventsResponse;
      if (currentCursor) {
        response = await sorobanServer.getEvents({
          filters,
          cursor: currentCursor,
          limit,
        });
      } else {
        if (resolvedStartLedger === undefined) {
          const latest = await sorobanServer.getLatestLedger();
          resolvedStartLedger = latest.sequence;
        }
        response = await sorobanServer.getEvents({
          filters,
          startLedger: resolvedStartLedger,
          limit,
        });
      }

      if (stopped) {
        return;
      }

      if (response.cursor) {
        currentCursor = response.cursor;
      } else if (typeof response.latestLedger === 'number') {
        resolvedStartLedger = response.latestLedger + 1;
      }

      for (const rawEvent of response.events ?? []) {
        if (stopped) {
          break;
        }
        try {
          const decoded = decodeContractEvent(rawEvent);
          onEvent?.(decoded);
        } catch (error) {
          onError?.(mapStellarError(error));
        }
      }
    } catch (error) {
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
    getCursor: () => currentCursor,
  };
}
