import { useCallback, useEffect, useRef, useState } from 'react';
import type { rpc } from '@stellar/stellar-sdk';
import type { NetworkName } from '../network';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import {
  subscribeContractEvents,
  type ContractEventsSubscription,
  type DecodedContractEvent,
} from '../soroban/events';

export interface UseContractEventsOptions {
  /** Stellar network to poll for contract events. */
  network: NetworkName;
  /** Optional contract IDs to filter events by. Ignored when `filters` is provided. */
  contractIds?: string[];
  /** Optional raw Soroban RPC event filters. */
  filters?: rpc.Api.EventFilter[];
  /** Ledger to start reading from when no `cursor` is supplied. */
  startLedger?: number;
  /** Optional pagination cursor to resume from. */
  cursor?: string;
  /** Maximum number of events kept in the ring buffer. Defaults to 100. */
  maxEvents?: number;
  /** Maximum number of events requested per poll. */
  limit?: number;
  /** Delay between polls in milliseconds. Defaults to 1500ms. */
  pollIntervalMs?: number;
  /** Optional custom Soroban RPC URL override. */
  rpcUrl?: string;
  /** Optional pre-configured Soroban RPC server. */
  server?: rpc.Server;
}

export interface UseContractEventsResult {
  /** Decoded contract events, oldest first, capped at `maxEvents`. */
  events: DecodedContractEvent[];
  /** Whether the hook is actively polling for events. */
  isListening: boolean;
  /** Last mapped error from the subscription, or null. */
  error: StellarKitError | null;
  /** Stops polling while preserving the pagination cursor. */
  pause: () => void;
  /** Restarts polling from the preserved cursor position. */
  resume: () => void;
  /** Clears the buffered events. */
  clear: () => void;
}

function mergeEvents(
  current: DecodedContractEvent[],
  incoming: DecodedContractEvent[],
  maxEvents: number,
): DecodedContractEvent[] {
  if (incoming.length === 0) {
    return current;
  }
  const seen = new Set(current.map((event) => event.id));
  const merged = [...current];
  for (const event of incoming) {
    if (seen.has(event.id)) {
      continue;
    }
    seen.add(event.id);
    merged.push(event);
  }
  return merged.length > maxEvents ? merged.slice(merged.length - maxEvents) : merged;
}

/**
 * React hook that subscribes to live Soroban contract events with a bounded ring buffer,
 * pause/resume controls, and cleanup on unmount or filter change.
 */
export function useContractEvents(options: UseContractEventsOptions): UseContractEventsResult {
  const { maxEvents = 100 } = options;
  if (!Number.isInteger(maxEvents) || maxEvents < 1) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'maxEvents must be a positive integer.',
    );
  }

  const [events, setEvents] = useState<DecodedContractEvent[]>([]);
  const [isListening, setIsListening] = useState(false);
  const [error, setError] = useState<StellarKitError | null>(null);

  const mountedRef = useRef(true);
  const subscriptionRef = useRef<ContractEventsSubscription | null>(null);
  const generationRef = useRef(0);

  const contractsKey = (options.contractIds ?? []).join(',');
  const filtersKey = JSON.stringify(options.filters ?? []);
  const { network, startLedger, cursor, limit, pollIntervalMs, rpcUrl, server } = options;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      generationRef.current += 1;
    };
  }, []);

  useEffect(() => {
    const generation = ++generationRef.current;
    setError(null);
    setIsListening(true);

    const isCurrent = (): boolean => mountedRef.current && generation === generationRef.current;

    const subscription = subscribeContractEvents({
      network,
      ...(options.contractIds !== undefined ? { contractIds: options.contractIds } : {}),
      ...(options.filters !== undefined ? { filters: options.filters } : {}),
      ...(startLedger !== undefined ? { startLedger } : {}),
      ...(cursor !== undefined ? { cursor } : {}),
      ...(limit !== undefined ? { limit } : {}),
      ...(pollIntervalMs !== undefined ? { pollIntervalMs } : {}),
      ...(rpcUrl !== undefined ? { rpcUrl } : {}),
      ...(server !== undefined ? { server } : {}),
      onEvent: (event) => {
        if (!isCurrent()) {
          return;
        }
        setEvents((prev) => mergeEvents(prev, [event], maxEvents));
      },
      onError: (subscriptionError) => {
        if (!isCurrent()) {
          return;
        }
        setError(mapStellarError(subscriptionError));
      },
    });

    subscriptionRef.current = subscription;

    return () => {
      generationRef.current += 1;
      subscription.unsubscribe();
      if (subscriptionRef.current === subscription) {
        subscriptionRef.current = null;
      }
    };
  }, [
    network,
    contractsKey,
    filtersKey,
    startLedger,
    cursor,
    limit,
    pollIntervalMs,
    rpcUrl,
    server,
    maxEvents,
  ]);

  const pause = useCallback((): void => {
    subscriptionRef.current?.pause();
    if (mountedRef.current) {
      setIsListening(false);
    }
  }, []);

  const resume = useCallback((): void => {
    subscriptionRef.current?.resume();
    if (mountedRef.current) {
      setIsListening(true);
    }
  }, []);

  const clear = useCallback((): void => {
    if (mountedRef.current) {
      setEvents([]);
    }
  }, []);

  return {
    events,
    isListening,
    error,
    pause,
    resume,
    clear,
  };
}
