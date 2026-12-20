import { StrKey, type Memo, type rpc, type xdr } from '@stellar/stellar-sdk';
import { createSorobanServer, type CustomNetworkName } from '../network';
import { createManagedAbortContext } from '../network/abort';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { invokeHookSafely, type StellarKitHooks } from '../observability/hooks';
import type { TransactionPreconditionsInput } from '../transactions/helpers';
import type { WalletAdapter } from '../wallets/adapters';
import {
  prepareAndRestoreContractTx,
  prepareContractTx,
  submitAndPollTx,
  type SubmitAndPollResult,
} from './helpers';

/** Lifecycle phases reported by `invokeContractWithWallet`. */
export type InvokeContractPhase =
  'fetching_account' | 'simulating' | 'awaiting_signature' | 'submitting' | 'polling' | 'confirmed';

/** Backward-compatible phase union for React hook consumers. */
export type SorobanInvokePhase = InvokeContractPhase | 'idle' | 'success' | 'error';

export interface InvokeContractWithWalletParams {
  contractId: string;
  method: string;
  args?: xdr.ScVal[] | undefined;
  network: CustomNetworkName;
  /** Wallet adapter used for signing. `wallet` is accepted as a legacy alias. */
  adapter?: WalletAdapter | undefined;
  wallet?: WalletAdapter | undefined;
  source?: string | undefined;
  sourceSequence?: string | undefined;
  fee?: string | undefined;
  timeout?: number | undefined;
  memo?: Memo | undefined;
  preconditions?: TransactionPreconditionsInput | undefined;
  rpcUrl?: string | undefined;
  server?: rpc.Server | undefined;
  pollIntervalMs?: number | undefined;
  maxAttempts?: number | undefined;
  /** Restore archived contract data automatically when simulation requires it. */
  autoRestore?: boolean | undefined;
  hooks?: StellarKitHooks | undefined;
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
  onPhaseChange?: ((phase: InvokeContractPhase) => void) | undefined;
}

function extractSequence(account: unknown): string {
  if (typeof account === 'string' || typeof account === 'number' || typeof account === 'bigint') {
    return String(account);
  }
  if (typeof account === 'object' && account !== null) {
    const record = account as {
      sequenceNumber?: (() => string | number | bigint) | string | number | bigint;
      sequence?: string | number | bigint;
    };
    if (typeof record.sequenceNumber === 'function') {
      return String(record.sequenceNumber());
    }
    if (record.sequenceNumber !== undefined) {
      return String(record.sequenceNumber);
    }
    if (record.sequence !== undefined) {
      return String(record.sequence);
    }
  }
  throw new StellarKitError(
    StellarErrorCode.INVALID_INPUT,
    'Soroban RPC getAccount() did not return an account sequence number.',
  );
}

async function resolveSourceAccount(
  adapter: WalletAdapter,
  race: <T>(promise: Promise<T>) => Promise<T>,
): Promise<string> {
  let publicKey: string | null = null;
  if (typeof adapter.getPublicKey === 'function') {
    publicKey = await race(adapter.getPublicKey());
  }
  if (!publicKey && typeof adapter.connect === 'function') {
    publicKey = await race(adapter.connect());
  }
  if (!publicKey || !StrKey.isValidEd25519PublicKey(publicKey)) {
    throw new StellarKitError(
      StellarErrorCode.BAD_AUTH,
      'Wallet adapter did not provide a valid Stellar public key.',
    );
  }
  return publicKey;
}

/**
 * Runs a complete Soroban contract mutation: resolve the source account and
 * sequence, prepare and optionally restore, sign with the wallet adapter,
 * submit, poll to confirmation, and emit lifecycle phase callbacks in order.
 */
export async function invokeContractWithWallet<T = unknown>(
  params: InvokeContractWithWalletParams,
): Promise<SubmitAndPollResult<T>> {
  const abortCtx = createManagedAbortContext({
    signal: params.signal,
    timeoutMs: params.timeoutMs,
  });
  try {
    const adapter = params.adapter ?? params.wallet;
    if (!adapter) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'A wallet adapter is required to invoke a Soroban contract.',
      );
    }
    const server = params.server ?? createSorobanServer(params.network, params.rpcUrl);
    const emit = (phase: InvokeContractPhase): void => {
      params.onPhaseChange?.(phase);
    };

    emit('fetching_account');
    abortCtx.throwIfAborted();
    const source = params.source ?? (await resolveSourceAccount(adapter, abortCtx.race));
    if (!StrKey.isValidEd25519PublicKey(source)) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Invalid source account: expected a valid Stellar G... public key.',
      );
    }

    let sourceSequence = params.sourceSequence;
    if (sourceSequence === undefined) {
      const getAccount = server.getAccount;
      if (typeof getAccount !== 'function') {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'Soroban server does not support getAccount().',
        );
      }
      const account = await abortCtx.race(getAccount.call(server, source));
      sourceSequence = extractSequence(account);
    }

    emit('simulating');
    abortCtx.throwIfAborted();
    const prepareBase = {
      contractId: params.contractId,
      method: params.method,
      ...(params.args !== undefined ? { args: params.args } : {}),
      source,
      sourceSequence,
      network: params.network,
      ...(params.fee !== undefined ? { fee: params.fee } : {}),
      ...(params.timeout !== undefined ? { timeout: params.timeout } : {}),
      ...(params.memo !== undefined ? { memo: params.memo } : {}),
      ...(params.preconditions !== undefined ? { preconditions: params.preconditions } : {}),
      ...(params.rpcUrl !== undefined ? { rpcUrl: params.rpcUrl } : {}),
      server,
      signal: abortCtx.signal,
    };

    const preparedTx = params.autoRestore
      ? (
          await abortCtx.race(
            prepareAndRestoreContractTx({
              ...prepareBase,
              adapter,
              ...(params.pollIntervalMs !== undefined
                ? { pollIntervalMs: params.pollIntervalMs }
                : {}),
              ...(params.maxAttempts !== undefined ? { maxPollAttempts: params.maxAttempts } : {}),
              ...(params.hooks !== undefined ? { hooks: params.hooks } : {}),
            }),
          )
        ).preparedTx
      : await abortCtx.race(
          prepareContractTx({
            ...prepareBase,
            ...(params.hooks !== undefined ? { hooks: params.hooks } : {}),
          }),
        );

    emit('awaiting_signature');
    abortCtx.throwIfAborted();
    const signedXdr = await abortCtx.race(adapter.signTransaction(preparedTx, params.network));
    if (typeof signedXdr !== 'string' || !signedXdr) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        'Wallet adapter did not return signed transaction XDR.',
      );
    }

    emit('submitting');
    abortCtx.throwIfAborted();
    let pollingEmitted = false;
    const hooks: StellarKitHooks = {
      ...(params.hooks ?? {}),
      onTxSubmitted: (event) => {
        invokeHookSafely(params.hooks?.onTxSubmitted, event);
        if (!pollingEmitted) {
          pollingEmitted = true;
          emit('polling');
        }
      },
    };
    const result = await submitAndPollTx<T>({
      transaction: signedXdr,
      network: params.network,
      server,
      ...(params.rpcUrl !== undefined ? { rpcUrl: params.rpcUrl } : {}),
      ...(params.pollIntervalMs !== undefined ? { pollIntervalMs: params.pollIntervalMs } : {}),
      ...(params.maxAttempts !== undefined ? { maxAttempts: params.maxAttempts } : {}),
      signal: abortCtx.signal,
      hooks,
    });

    abortCtx.throwIfAborted();
    emit('confirmed');
    return result;
  } catch (error) {
    throw mapStellarError(error);
  } finally {
    abortCtx.cleanup();
  }
}
