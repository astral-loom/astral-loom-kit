import { useEffect, useState } from 'react';
import { Horizon, rpc } from '@stellar/stellar-sdk';
import { NetworkName, createSorobanServer, switchNetwork } from '../network';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { scValToJs } from '../soroban';

export type TransactionPollingMode = 'soroban' | 'horizon';
export type TransactionTrackingStatus = 'idle' | 'pending' | 'success' | 'failed' | 'timeout';

export interface UseTransactionStatusOptions {
  hash?: string | null;
  mode?: TransactionPollingMode;
  network?: NetworkName;
  rpcUrl?: string;
  horizonUrl?: string;
  sorobanServer?: rpc.Server;
  horizonServer?: Horizon.Server;
  /** Polling interval in milliseconds. Defaults to 1000ms. */
  pollIntervalMs?: number;
  /** Maximum number of poll attempts before timing out. Defaults to 30. */
  maxAttempts?: number;
}

export interface UseTransactionStatusResult<T = unknown> {
  status: TransactionTrackingStatus;
  ledger?: number | undefined;
  result?: T | undefined;
  error?: StellarKitError | null;
}

interface HorizonNotFoundLike {
  response?: { status?: number; data?: { status?: number } };
  status?: number;
}

function isHorizonNotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as HorizonNotFoundLike;
  return (
    candidate.status === 404 ||
    candidate.response?.status === 404 ||
    candidate.response?.data?.status === 404
  );
}

/**
 * React hook that polls Soroban RPC (`getTransaction`) or Horizon (`/transactions/:hash`)
 * by transaction hash until confirmed, failed, or timed out.
 */
export function useTransactionStatus<T = unknown>(
  options: UseTransactionStatusOptions,
): UseTransactionStatusResult<T> {
  const {
    hash,
    mode = 'soroban',
    network = 'testnet',
    rpcUrl,
    horizonUrl,
    sorobanServer,
    horizonServer,
    pollIntervalMs = 1000,
    maxAttempts = 30,
  } = options;

  const trimmedHash = hash?.trim() ?? '';

  const [state, setState] = useState<UseTransactionStatusResult<T>>(() => ({
    status: trimmedHash ? 'pending' : 'idle',
    error: null,
  }));

  useEffect(() => {
    if (!trimmedHash) {
      setState({ status: 'idle', ledger: undefined, result: undefined, error: null });
      return;
    }

    let cancelled = false;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;

    setState({ status: 'pending', ledger: undefined, result: undefined, error: null });

    const clearTimer = () => {
      if (timerId !== null) {
        clearTimeout(timerId);
        timerId = null;
      }
    };

    const scheduleNext = () => {
      if (cancelled) return;
      if (attempts >= maxAttempts) {
        setState({
          status: 'timeout',
          ledger: undefined,
          result: undefined,
          error: new StellarKitError(
            StellarErrorCode.TX_EXPIRED,
            `Timed out waiting for transaction ${trimmedHash} after ${maxAttempts} attempts.`,
          ),
        });
        return;
      }
      timerId = setTimeout(() => {
        void pollOnce();
      }, pollIntervalMs);
    };

    const pollOnce = async () => {
      if (cancelled) return;
      attempts += 1;

      try {
        if (mode === 'horizon') {
          const server = horizonServer ?? switchNetwork(network, horizonUrl);
          const txRecord = (await server
            .transactions()
            .transaction(trimmedHash)
            .call()) as unknown as {
            successful?: boolean;
            ledger_attr?: number;
            ledger?: number;
          };
          if (cancelled) return;

          const ledger =
            typeof txRecord.ledger_attr === 'number'
              ? txRecord.ledger_attr
              : typeof txRecord.ledger === 'number'
                ? txRecord.ledger
                : undefined;
          if (txRecord.successful === false) {
            setState({
              status: 'failed',
              ledger,
              result: txRecord as T,
              error: new StellarKitError(
                StellarErrorCode.SIMULATION_FAILED,
                `Transaction ${trimmedHash} failed on Horizon.`,
                txRecord,
              ),
            });
            return;
          }

          setState({
            status: 'success',
            ledger,
            result: txRecord as T,
            error: null,
          });
          return;
        }

        const server = sorobanServer ?? createSorobanServer(network, rpcUrl);
        const statusResp = await server.getTransaction(trimmedHash);
        if (cancelled) return;

        if (statusResp.status === rpc.Api.GetTransactionStatus.SUCCESS) {
          const decoded = statusResp.returnValue
            ? scValToJs<T>(statusResp.returnValue)
            : (statusResp as unknown as T);
          setState({
            status: 'success',
            ledger: statusResp.ledger,
            result: decoded,
            error: null,
          });
          return;
        }

        if (statusResp.status === rpc.Api.GetTransactionStatus.FAILED) {
          setState({
            status: 'failed',
            ledger: statusResp.ledger,
            result: statusResp as unknown as T,
            error: new StellarKitError(
              StellarErrorCode.SIMULATION_FAILED,
              `Soroban transaction ${trimmedHash} failed on-chain.`,
              statusResp,
            ),
          });
          return;
        }

        scheduleNext();
      } catch (rawError) {
        if (cancelled) return;

        if (mode === 'horizon' && isHorizonNotFound(rawError)) {
          scheduleNext();
          return;
        }

        setState({
          status: 'failed',
          ledger: undefined,
          result: undefined,
          error: mapStellarError(rawError),
        });
      }
    };

    void pollOnce();

    return () => {
      cancelled = true;
      clearTimer();
    };
  }, [
    trimmedHash,
    mode,
    network,
    rpcUrl,
    horizonUrl,
    sorobanServer,
    horizonServer,
    pollIntervalMs,
    maxAttempts,
  ]);

  return state;
}
