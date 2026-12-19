import { useCallback, useEffect, useRef, useState } from 'react';
import { rpc, xdr } from '@stellar/stellar-sdk';
import { StellarKitError, mapStellarError } from '../errors';
import { CustomNetworkName } from '../network';
import { ReadContractParams, readContract } from '../soroban';

export interface UseSorobanReadOptions {
  /** Soroban contract ID (`C...`). */
  contractId: string;
  /** Contract method name to invoke via read-only simulation. */
  method: string;
  /** Optional `xdr.ScVal` arguments, serialized into a stable base64 XDR dependency key. */
  args?: xdr.ScVal[];
  /** Target Stellar network (built-in or custom). Defaults to `'testnet'`. */
  network?: CustomNetworkName;
  /** Optional simulation source account public key. */
  source?: string;
  /** Optional custom Soroban RPC URL override. */
  rpcUrl?: string;
  /** Optional pre-configured Soroban RPC server instance. */
  server?: rpc.Server;
  /** Set `false` to defer reads until wallet/inputs are ready. Defaults to `true`. */
  enabled?: boolean;
  /** Optional polling interval in milliseconds. Disabled when omitted or `<= 0`. */
  refetchIntervalMs?: number;
  /** Optional custom read function (defaults to `readContract`). */
  reader?: <T = unknown>(params: ReadContractParams) => Promise<T>;
}

export interface UseSorobanReadResult<T = unknown> {
  data: T | null;
  loading: boolean;
  error: StellarKitError | null;
  refetch: () => Promise<void>;
}

/**
 * Serializes an array of Soroban `xdr.ScVal` arguments into a deterministic
 * base64 XDR dependency key so fresh array literals do not trigger infinite re-renders.
 */
export function serializeScValArgs(args?: xdr.ScVal[]): string {
  if (!args || args.length === 0) {
    return '';
  }
  return args.map((arg) => arg.toXDR('base64')).join('|');
}

/**
 * React hook for reactive read-only Soroban contract calls via simulation.
 * Serializes `ScVal` args into a stable base64 XDR key, cancels stale simulations
 * with `AbortSignal` on unmount or argument change, and maps errors to `StellarKitError`.
 */
export function useSorobanRead<T = unknown>(
  options: UseSorobanReadOptions,
): UseSorobanReadResult<T> {
  const {
    contractId,
    method,
    args,
    network = 'testnet',
    source,
    rpcUrl,
    server,
    enabled = true,
    refetchIntervalMs,
    reader = readContract,
  } = options;

  const argsKey = serializeScValArgs(args);

  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<StellarKitError | null>(null);

  const argsRef = useRef<xdr.ScVal[] | undefined>(args);
  argsRef.current = args;
  const serverRef = useRef<rpc.Server | undefined>(server);
  serverRef.current = server;
  const readerRef = useRef(reader);
  readerRef.current = reader;

  const requestIdRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  const shouldFetch = enabled && Boolean(contractId?.trim()) && Boolean(method?.trim());

  const executeRead = useCallback(async (): Promise<void> => {
    if (!shouldFetch) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      requestIdRef.current += 1;
      setLoading(false);
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;

    setLoading(true);
    setError(null);

    try {
      const result = await readerRef.current<T>({
        contractId,
        method,
        ...(argsRef.current !== undefined ? { args: argsRef.current } : {}),
        network,
        ...(source !== undefined ? { source } : {}),
        ...(rpcUrl !== undefined ? { rpcUrl } : {}),
        ...(serverRef.current !== undefined ? { server: serverRef.current } : {}),
        signal: controller.signal,
      });

      if (controller.signal.aborted || requestIdRef.current !== requestId) {
        return;
      }

      setData(result);
      setError(null);
      setLoading(false);
    } catch (err) {
      if (controller.signal.aborted || requestIdRef.current !== requestId) {
        return;
      }
      setError(mapStellarError(err));
      setLoading(false);
    }
  }, [shouldFetch, contractId, method, argsKey, network, source, rpcUrl]);

  useEffect(() => {
    void executeRead();

    let intervalId: ReturnType<typeof setInterval> | undefined;
    if (shouldFetch && refetchIntervalMs && refetchIntervalMs > 0) {
      intervalId = setInterval(() => {
        void executeRead();
      }, refetchIntervalMs);
    }

    return () => {
      if (intervalId !== undefined) {
        clearInterval(intervalId);
      }
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      requestIdRef.current += 1;
    };
  }, [executeRead, shouldFetch, refetchIntervalMs]);

  const refetch = useCallback(async (): Promise<void> => {
    await executeRead();
  }, [executeRead]);

  return { data, loading, error, refetch };
}
