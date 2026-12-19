import type { FeeBumpTransaction, Horizon, Transaction } from '@stellar/stellar-sdk';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors/mapper';
import { switchNetwork, type NetworkName } from '../network/config';

export interface SubmitClassicTxOptions {
  transaction: Transaction | FeeBumpTransaction;
  network: NetworkName;
  horizonUrl?: string;
  server?: Horizon.Server;
  pollIntervalMs?: number;
  maxPollAttempts?: number;
  signal?: AbortSignal;
}

export interface SubmitClassicTxResult {
  hash: string;
  ledger: number;
  successful: boolean;
  envelopeXdr: string;
  resultXdr: string;
  resultMetaXdr: string;
}

interface RawHorizonTxResponse {
  hash?: string;
  ledger?: number;
  ledger_attr?: number;
  successful?: boolean;
  envelope_xdr?: string;
  result_xdr?: string;
  result_meta_xdr?: string;
}

function createAbortError(signal: AbortSignal): StellarKitError {
  return new StellarKitError(
    StellarErrorCode.UNKNOWN_ERROR,
    'Transaction submission was aborted.',
    signal.reason ?? new Error('Aborted'),
    {
      isRetryable: false,
      suggestedAction: 'Retry submission if the cancellation was unintentional.',
    },
  );
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError(signal));
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError(signal!));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function getHttpStatus(error: unknown): number | undefined {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }
  const obj = error as {
    status?: number;
    response?: { status?: number; data?: { status?: number } };
  };
  return obj.response?.data?.status ?? obj.response?.status ?? obj.status;
}

function isRecoverableSubmitTimeout(error: unknown): boolean {
  const status = getHttpStatus(error);
  if (status === 504) {
    return true;
  }
  if (status !== undefined && status >= 400 && status < 500) {
    return false;
  }
  if (typeof error === 'object' && error !== null) {
    const obj = error as { code?: unknown; message?: unknown };
    const code = typeof obj.code === 'string' ? obj.code.toUpperCase() : '';
    if (code === 'ETIMEDOUT' || code === 'ECONNABORTED' || code === 'ERR_NETWORK') {
      return true;
    }
    const msg = typeof obj.message === 'string' ? obj.message.toLowerCase() : '';
    if (msg.includes('504') || msg.includes('gateway timeout') || msg.includes('timeout')) {
      return true;
    }
  }
  return false;
}

function formatResult(res: RawHorizonTxResponse, fallbackHash: string): SubmitClassicTxResult {
  return {
    hash: res.hash ?? fallbackHash,
    ledger: res.ledger ?? res.ledger_attr ?? 0,
    successful: res.successful ?? true,
    envelopeXdr: res.envelope_xdr ?? '',
    resultXdr: res.result_xdr ?? '',
    resultMetaXdr: res.result_meta_xdr ?? '',
  };
}

/**
 * Submits a classic Stellar transaction to Horizon with automatic HTTP 504 / transient
 * timeout recovery via hash polling.
 *
 * Definitive 4xx rejections (e.g. `tx_bad_auth`, `op_underfunded`) are immediately mapped
 * and thrown as `StellarKitError` without retrying.
 */
export async function submitClassicTxWithRetry(
  options: SubmitClassicTxOptions,
): Promise<SubmitClassicTxResult> {
  const {
    transaction,
    network,
    horizonUrl,
    server,
    pollIntervalMs = 2000,
    maxPollAttempts = 10,
    signal,
  } = options;

  if (signal?.aborted) {
    throw createAbortError(signal);
  }

  const txHash = Buffer.from(transaction.hash()).toString('hex');
  const horizonServer = server ?? switchNetwork(network, horizonUrl);

  let submitError: unknown;
  try {
    const response = (await horizonServer.submitTransaction(
      transaction,
    )) as unknown as RawHorizonTxResponse;
    return formatResult(response, txHash);
  } catch (err) {
    if (!isRecoverableSubmitTimeout(err)) {
      throw mapStellarError(err);
    }
    submitError = err;
  }

  // Recover from HTTP 504 / transient timeout by polling Horizon by transaction hash
  for (let attempt = 0; attempt < maxPollAttempts; attempt++) {
    if (signal?.aborted) {
      throw createAbortError(signal);
    }

    if (attempt > 0 && pollIntervalMs > 0) {
      await sleep(pollIntervalMs, signal);
    }

    if (signal?.aborted) {
      throw createAbortError(signal);
    }

    try {
      const txRecord = (await horizonServer
        .transactions()
        .transaction(txHash)
        .call()) as unknown as RawHorizonTxResponse;
      return formatResult(txRecord, txHash);
    } catch (pollErr) {
      const pollStatus = getHttpStatus(pollErr);
      if (pollStatus === 404) {
        continue;
      }
      if (!isRecoverableSubmitTimeout(pollErr)) {
        throw mapStellarError(pollErr);
      }
      submitError = pollErr;
    }
  }

  throw mapStellarError(submitError);
}
