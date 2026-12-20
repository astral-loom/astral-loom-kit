import { useCallback, useEffect, useRef, useState } from 'react';
import { StrKey } from '@stellar/stellar-sdk';
import { StellarKitError, mapStellarError } from '../errors';
import { systemClock, type Clock } from '../utils/clock';
import {
  AccountBalanceSummary,
  CustomNetworkName,
  FetchAccountBalanceSummaryParams,
  fetchAccountBalanceSummary,
} from '../network';

export interface UseAccountBalanceOptions {
  /** Stellar Ed25519 public key (`G...`). Empty or invalid keys skip fetching cleanly. */
  publicKey?: string;
  /** Target Stellar network (built-in or custom). Defaults to `'testnet'`. */
  network?: CustomNetworkName;
  /** Optional custom Horizon URL override. */
  horizonUrl?: string;
  /** Optional polling interval in milliseconds. Disabled when omitted or `<= 0`. */
  refreshIntervalMs?: number;
  /** Set `false` to defer fetching until inputs/wallet are ready. Defaults to `true`. */
  enabled?: boolean;
  /** Optional cache TTL in milliseconds for instant hydration across re-mounts. Defaults to `0` (disabled). */
  cacheTtlMs?: number;
  /** Optional clock for deterministic cache expiry. Defaults to the system clock. */
  clock?: Clock;
  /** Optional custom fetcher implementation (defaults to `fetchAccountBalanceSummary`). */
  fetcher?: (params: FetchAccountBalanceSummaryParams) => Promise<AccountBalanceSummary>;
}

export interface UseAccountBalanceResult {
  data: AccountBalanceSummary | null;
  loading: boolean;
  error: StellarKitError | null;
  refetch: () => Promise<void>;
}

interface CacheEntry {
  data: AccountBalanceSummary;
  timestamp: number;
}

const accountBalanceCache = new Map<string, CacheEntry>();

function buildCacheKey(publicKey: string, network: string, horizonUrl?: string): string {
  return `${network}::${horizonUrl ?? ''}::${publicKey}`;
}

/**
 * Clears the in-memory `useAccountBalance` cache (useful in tests or on wallet disconnect).
 */
export function clearAccountBalanceCache(): void {
  accountBalanceCache.clear();
}

/**
 * React hook for fetching a Stellar account's balances and minimum XLM reserve.
 * Handles `AbortController` cancellation, stale-closure protection, optional caching,
 * manual `refetch()`, and optional polling with automatic timer teardown.
 */
export function useAccountBalance(options: UseAccountBalanceOptions = {}): UseAccountBalanceResult {
  const {
    publicKey,
    network = 'testnet',
    horizonUrl,
    refreshIntervalMs,
    enabled = true,
    cacheTtlMs = 0,
    clock = systemClock,
    fetcher = fetchAccountBalanceSummary,
  } = options;

  const isValidKey = typeof publicKey === 'string' && StrKey.isValidEd25519PublicKey(publicKey);
  const shouldFetch = enabled && isValidKey;

  const [data, setData] = useState<AccountBalanceSummary | null>(() => {
    if (!shouldFetch || cacheTtlMs <= 0 || !publicKey) {
      return null;
    }
    const cached = accountBalanceCache.get(buildCacheKey(publicKey, network, horizonUrl));
    if (cached && clock.now() - cached.timestamp <= cacheTtlMs) {
      return cached.data;
    }
    return null;
  });
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<StellarKitError | null>(null);

  const requestIdRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const executeFetch = useCallback(
    async (bypassCache: boolean): Promise<void> => {
      if (!shouldFetch || !publicKey) {
        abortControllerRef.current?.abort();
        abortControllerRef.current = null;
        requestIdRef.current += 1;
        setData(null);
        setError(null);
        setLoading(false);
        return;
      }

      const cacheKey = buildCacheKey(publicKey, network, horizonUrl);
      if (!bypassCache && cacheTtlMs > 0) {
        const cached = accountBalanceCache.get(cacheKey);
        if (cached && clock.now() - cached.timestamp <= cacheTtlMs) {
          setData(cached.data);
          setError(null);
          setLoading(false);
          return;
        }
      }

      abortControllerRef.current?.abort();
      const controller = new AbortController();
      abortControllerRef.current = controller;
      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;

      setLoading(true);
      setError(null);

      try {
        const summary = await fetcherRef.current({
          publicKey,
          network,
          horizonUrl,
          signal: controller.signal,
        });

        if (controller.signal.aborted || requestIdRef.current !== requestId) {
          return;
        }

        if (cacheTtlMs > 0) {
          accountBalanceCache.set(cacheKey, { data: summary, timestamp: clock.now() });
        }
        setData(summary);
        setError(null);
        setLoading(false);
      } catch (err) {
        if (controller.signal.aborted || requestIdRef.current !== requestId) {
          return;
        }
        setError(mapStellarError(err));
        setLoading(false);
      }
    },
    [shouldFetch, publicKey, network, horizonUrl, cacheTtlMs, clock],
  );

  useEffect(() => {
    void executeFetch(false);

    let intervalId: ReturnType<typeof setInterval> | undefined;
    if (shouldFetch && refreshIntervalMs && refreshIntervalMs > 0) {
      intervalId = setInterval(() => {
        void executeFetch(true);
      }, refreshIntervalMs);
    }

    return () => {
      if (intervalId !== undefined) {
        clearInterval(intervalId);
      }
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      requestIdRef.current += 1;
    };
  }, [executeFetch, shouldFetch, refreshIntervalMs]);

  const refetch = useCallback(async (): Promise<void> => {
    await executeFetch(true);
  }, [executeFetch]);

  return { data, loading, error, refetch };
}
