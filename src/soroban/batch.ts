import type { rpc, xdr } from '@stellar/stellar-sdk';
import type { LoomRequestCache, NetworkName } from '../network';
import type { StellarKitHooks } from '../observability/hooks';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { readContract } from './helpers';

export interface BatchReadCall {
  contractId: string;
  method: string;
  args?: xdr.ScVal[];
  source?: string;
  cache?: LoomRequestCache;
  cacheTtlMs?: number;
  timeoutMs?: number;
  hooks?: StellarKitHooks;
}

export interface ReadContractBatchOptions {
  network: NetworkName;
  rpcUrl?: string;
  server?: rpc.Server;
  /** Maximum number of concurrent simulations. Defaults to 5. */
  concurrency?: number;
  signal?: AbortSignal;
}

export type BatchReadResult<T = unknown> =
  { status: 'fulfilled'; value: T } | { status: 'rejected'; error: StellarKitError };

function abortError(): StellarKitError {
  return new StellarKitError(StellarErrorCode.ABORTED, 'Read contract batch was aborted.');
}

/**
 * Runs read-only Soroban contract simulations in parallel with bounded
 * concurrency while preserving input order. A failing call is returned as a
 * rejected result and never discards successful siblings.
 */
export async function readContractBatch<T = unknown>(
  calls: readonly BatchReadCall[],
  options: ReadContractBatchOptions,
): Promise<BatchReadResult<T>[]> {
  const concurrency = options.concurrency ?? 5;
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'concurrency must be a positive integer.',
    );
  }

  if (calls.length === 0) {
    return [];
  }

  const results: BatchReadResult<T>[] = new Array(calls.length);
  let nextIndex = 0;

  const runWorker = async (): Promise<void> => {
    while (nextIndex < calls.length) {
      const index = nextIndex++;
      if (options.signal?.aborted) {
        results[index] = { status: 'rejected', error: abortError() };
        continue;
      }
      const call = calls[index];
      if (!call) {
        results[index] = {
          status: 'rejected',
          error: new StellarKitError(StellarErrorCode.INVALID_INPUT, 'Missing batch read call.'),
        };
        continue;
      }
      try {
        const value = await readContract<T>({
          ...call,
          network: options.network,
          ...(options.rpcUrl !== undefined ? { rpcUrl: options.rpcUrl } : {}),
          ...(options.server !== undefined ? { server: options.server } : {}),
          ...(options.signal !== undefined ? { signal: options.signal } : {}),
        });
        if (options.signal?.aborted) {
          results[index] = { status: 'rejected', error: abortError() };
        } else {
          results[index] = { status: 'fulfilled', value };
        }
      } catch (error) {
        const mapped = mapStellarError(error);
        results[index] = {
          status: 'rejected',
          error:
            options.signal?.aborted && mapped.code !== StellarErrorCode.ABORTED
              ? abortError()
              : mapped,
        };
      }
    }
  };

  const workerCount = Math.min(concurrency, calls.length);
  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));

  return results;
}
