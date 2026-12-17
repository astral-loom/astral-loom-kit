import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Memo,
  StrKey,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import {
  NetworkName,
  SIMULATION_SOURCE_ACCOUNT,
  createSorobanServer,
  getNetwork,
} from '../network';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { DEFAULT_TX_TIMEOUT } from '../transactions/helpers';
import type { WalletAdapter } from '../wallets';

export type ScValTypeHint =
  | 'address'
  | 'symbol'
  | 'string'
  | 'bool'
  | 'bytes'
  | 'u32'
  | 'i32'
  | 'u64'
  | 'i64'
  | 'u128'
  | 'i128'
  | 'u256'
  | 'i256'
  | 'void';

export interface InvokeContractParams {
  contractId: string;
  method: string;
  args?: xdr.ScVal[];
  source: string;
  sourceSequence: string;
  network: NetworkName;
  fee?: string;
  /** Transaction timeout in seconds. Defaults to 180s. */
  timeout?: number;
  memo?: Memo;
}

/**
 * Builds an unsigned Soroban contract invocation transaction.
 * For state-mutating calls, assemble it with `prepareContractTx()` before signing.
 */
export function buildInvokeContractTx(params: InvokeContractParams): Transaction {
  try {
    const {
      contractId,
      method,
      args = [],
      source,
      sourceSequence,
      network,
      fee,
      timeout,
      memo,
    } = params;

    if (!StrKey.isValidContract(contractId)) {
      throw new Error(`Invalid Soroban contract ID: ${contractId}`);
    }
    if (!method || !method.trim()) {
      throw new Error('Contract method name must be a non-empty string.');
    }

    const networkConfig = getNetwork(network);
    const contract = new Contract(contractId);
    const account = new Account(source, sourceSequence);

    const builder = new TransactionBuilder(account, {
      fee: fee || BASE_FEE,
      networkPassphrase: networkConfig.networkPassphrase,
    }).addOperation(contract.call(method.trim(), ...args));

    if (memo) {
      builder.addMemo(memo);
    }

    return builder.setTimeout(timeout ?? DEFAULT_TX_TIMEOUT).build();
  } catch (error) {
    throw mapStellarError(error);
  }
}

/**
 * Converts a JavaScript value into a Soroban `xdr.ScVal`.
 * Pass an optional `type` hint (`'address'`, `'symbol'`, `'u32'`, `'i128'`, etc.)
 * to encode strongly-typed contract arguments.
 */
export function jsToScVal(val: unknown, type?: ScValTypeHint): xdr.ScVal {
  try {
    if (type === 'address') {
      if (typeof val !== 'string') {
        throw new Error('Address ScVal requires a Stellar G... or C... string.');
      }
      return new Address(val).toScVal();
    }
    if (type === 'void') {
      return xdr.ScVal.scvVoid();
    }
    if (type) {
      return nativeToScVal(val, { type });
    }
    return nativeToScVal(val);
  } catch (error) {
    throw mapStellarError(error);
  }
}

/**
 * Decodes a Soroban `xdr.ScVal` back into its native JavaScript representation.
 */
export function scValToJs<T = unknown>(val: xdr.ScVal): T {
  try {
    return scValToNative(val) as T;
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface SimulateContractParams {
  transaction: Transaction;
  network: NetworkName;
  rpcUrl?: string;
  server?: rpc.Server;
}

export type SimulateContractResult<T = unknown> =
  | {
      status: 'success';
      minResourceFee: string;
      retval?: xdr.ScVal;
      decodedResult?: T;
      simulation: rpc.Api.SimulateTransactionSuccessResponse;
    }
  | {
      status: 'restore';
      minResourceFee: string;
      restorePreamble: rpc.Api.SimulateTransactionRestoreResponse['restorePreamble'];
      simulation: rpc.Api.SimulateTransactionRestoreResponse;
    };

/**
 * Simulates a Soroban transaction against Soroban RPC, distinguishing success,
 * state restoration required, and simulation errors.
 */
export async function simulateContractCall<T = unknown>(
  params: SimulateContractParams,
): Promise<SimulateContractResult<T>> {
  try {
    const server = params.server ?? createSorobanServer(params.network, params.rpcUrl);
    const simResponse = await server.simulateTransaction(params.transaction);

    if (rpc.Api.isSimulationError(simResponse)) {
      throw mapStellarError(simResponse);
    }

    if (rpc.Api.isSimulationRestore(simResponse)) {
      return {
        status: 'restore',
        minResourceFee: simResponse.minResourceFee,
        restorePreamble: simResponse.restorePreamble,
        simulation: simResponse,
      };
    }

    const retval = simResponse.result?.retval;
    return {
      status: 'success',
      minResourceFee: simResponse.minResourceFee,
      retval,
      decodedResult: retval ? scValToJs<T>(retval) : undefined,
      simulation: simResponse,
    };
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface ReadContractParams {
  contractId: string;
  method: string;
  args?: xdr.ScVal[];
  network: NetworkName;
  source?: string;
  rpcUrl?: string;
  server?: rpc.Server;
}

/**
 * Executes a read-only Soroban contract call via simulation (no wallet signature
 * or on-chain fee required) and returns the decoded native JS value.
 */
export async function readContract<T = unknown>(params: ReadContractParams): Promise<T> {
  try {
    const tx = buildInvokeContractTx({
      contractId: params.contractId,
      method: params.method,
      args: params.args,
      source: params.source ?? SIMULATION_SOURCE_ACCOUNT,
      sourceSequence: '0',
      network: params.network,
    });

    const sim = await simulateContractCall<T>({
      transaction: tx,
      network: params.network,
      rpcUrl: params.rpcUrl,
      server: params.server,
    });

    if (sim.status === 'restore') {
      throw new StellarKitError(
        StellarErrorCode.RESTORE_REQUIRED,
        'Soroban contract data has expired and must be restored before reading.',
        sim.simulation,
      );
    }

    return sim.decodedResult as T;
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface PrepareContractTxParams extends InvokeContractParams {
  rpcUrl?: string;
  server?: rpc.Server;
}

/**
 * Builds, simulates, and assembles a Soroban contract invocation transaction
 * with resource fees, footprint, and auth entries ready for wallet signing.
 */
export async function prepareContractTx(params: PrepareContractTxParams): Promise<Transaction> {
  try {
    const server = params.server ?? createSorobanServer(params.network, params.rpcUrl);
    const unsignedTx = buildInvokeContractTx(params);
    const sim = await simulateContractCall({
      transaction: unsignedTx,
      network: params.network,
      server,
    });

    if (sim.status === 'restore') {
      throw new StellarKitError(
        StellarErrorCode.RESTORE_REQUIRED,
        'Soroban contract data has expired and must be restored before invocation.',
        sim.simulation,
      );
    }

    return rpc.assembleTransaction(unsignedTx, sim.simulation).build();
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface SubmitAndPollParams {
  /** Signed Stellar transaction or base64 XDR envelope. */
  transaction: Transaction | string;
  network: NetworkName;
  rpcUrl?: string;
  server?: rpc.Server;
  /** Polling interval in milliseconds. Defaults to 1000ms. */
  pollIntervalMs?: number;
  /** Maximum number of poll attempts before timing out. Defaults to 30. */
  maxAttempts?: number;
}

export interface SubmitAndPollResult<T = unknown> {
  hash: string;
  status: 'SUCCESS';
  ledger: number;
  returnValue?: xdr.ScVal;
  decodedResult?: T;
  response: rpc.Api.GetSuccessfulTransactionResponse;
}

/**
 * Submits a signed Soroban transaction to Soroban RPC and polls `getTransaction`
 * until the ledger confirms success or failure.
 */
export async function submitAndPollTx<T = unknown>(
  params: SubmitAndPollParams,
): Promise<SubmitAndPollResult<T>> {
  try {
    const { network, rpcUrl, pollIntervalMs = 1000, maxAttempts = 30 } = params;
    const networkConfig = getNetwork(network, rpcUrl ? { rpcUrl } : undefined);
    const server = params.server ?? createSorobanServer(network, rpcUrl);

    const tx =
      typeof params.transaction === 'string'
        ? (TransactionBuilder.fromXDR(
            params.transaction,
            networkConfig.networkPassphrase,
          ) as Transaction)
        : params.transaction;

    const sendResp = await server.sendTransaction(tx);
    if (sendResp.status === 'ERROR') {
      throw new StellarKitError(
        StellarErrorCode.SIMULATION_FAILED,
        `Transaction submission rejected by Soroban RPC (status: ${sendResp.status}).`,
        sendResp,
      );
    }

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const statusResp = await server.getTransaction(sendResp.hash);

      if (statusResp.status === rpc.Api.GetTransactionStatus.SUCCESS) {
        const returnValue = statusResp.returnValue;
        return {
          hash: sendResp.hash,
          status: 'SUCCESS',
          ledger: statusResp.ledger,
          returnValue,
          decodedResult: returnValue ? scValToJs<T>(returnValue) : undefined,
          response: statusResp,
        };
      }

      if (statusResp.status === rpc.Api.GetTransactionStatus.FAILED) {
        throw new StellarKitError(
          StellarErrorCode.SIMULATION_FAILED,
          `Soroban transaction ${sendResp.hash} failed on-chain.`,
          statusResp,
        );
      }

      if (attempt < maxAttempts - 1 && pollIntervalMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
      }
    }

    throw new StellarKitError(
      StellarErrorCode.TX_EXPIRED,
      `Timed out waiting for Soroban transaction ${sendResp.hash} confirmation after ${maxAttempts} attempts.`,
      sendResp,
    );
  } catch (error) {
    throw mapStellarError(error);
  }
}

export type SorobanInvokePhase = 'simulating' | 'awaiting_signature' | 'submitting' | 'polling';

export interface InvokeContractWithWalletParams extends PrepareContractTxParams {
  wallet: WalletAdapter;
  /** Polling interval in milliseconds. Defaults to 1000ms. */
  pollIntervalMs?: number;
  /** Maximum number of poll attempts before timing out. Defaults to 30. */
  maxAttempts?: number;
  /** Optional AbortSignal to cancel polling cleanly. */
  signal?: AbortSignal;
  /** Optional callback invoked on each phase transition. */
  onPhaseChange?: (phase: SorobanInvokePhase) => void;
}

function waitWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Operation aborted.'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Operation aborted.'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Orchestrates a full Soroban state-mutating contract call:
 * 1. Simulates and prepares the transaction (`simulating`)
 * 2. Prompts the connected wallet to sign (`awaiting_signature`)
 * 3. Submits the signed XDR to Soroban RPC (`submitting`)
 * 4. Polls `getTransaction` until ledger confirmation (`polling`)
 */
export async function invokeContractWithWallet<T = unknown>(
  params: InvokeContractWithWalletParams,
): Promise<SubmitAndPollResult<T>> {
  try {
    const {
      wallet,
      network,
      rpcUrl,
      pollIntervalMs = 1000,
      maxAttempts = 30,
      signal,
      onPhaseChange,
    } = params;

    const networkConfig = getNetwork(network, rpcUrl ? { rpcUrl } : undefined);
    const server = params.server ?? createSorobanServer(network, rpcUrl);

    onPhaseChange?.('simulating');
    const preparedTx = await prepareContractTx({
      contractId: params.contractId,
      method: params.method,
      args: params.args,
      source: params.source,
      sourceSequence: params.sourceSequence,
      network,
      fee: params.fee,
      timeout: params.timeout,
      memo: params.memo,
      rpcUrl,
      server,
    });

    if (signal?.aborted) {
      throw new Error('Operation aborted.');
    }

    onPhaseChange?.('awaiting_signature');
    const signedXdr = await wallet.signTransaction(preparedTx, network);

    if (signal?.aborted) {
      throw new Error('Operation aborted.');
    }

    onPhaseChange?.('submitting');
    const signedTx = TransactionBuilder.fromXDR(
      signedXdr,
      networkConfig.networkPassphrase,
    ) as Transaction;

    const sendResp = await server.sendTransaction(signedTx);
    if (sendResp.status === 'ERROR') {
      throw new StellarKitError(
        StellarErrorCode.SIMULATION_FAILED,
        `Transaction submission rejected by Soroban RPC (status: ${sendResp.status}).`,
        sendResp,
      );
    }

    onPhaseChange?.('polling');
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (signal?.aborted) {
        throw new Error('Operation aborted.');
      }

      const statusResp = await server.getTransaction(sendResp.hash);

      if (statusResp.status === rpc.Api.GetTransactionStatus.SUCCESS) {
        const returnValue = statusResp.returnValue;
        return {
          hash: sendResp.hash,
          status: 'SUCCESS',
          ledger: statusResp.ledger,
          returnValue,
          decodedResult: returnValue ? scValToJs<T>(returnValue) : undefined,
          response: statusResp,
        };
      }

      if (statusResp.status === rpc.Api.GetTransactionStatus.FAILED) {
        throw new StellarKitError(
          StellarErrorCode.SIMULATION_FAILED,
          `Soroban transaction ${sendResp.hash} failed on-chain.`,
          statusResp,
        );
      }

      if (attempt < maxAttempts - 1 && pollIntervalMs > 0) {
        await waitWithSignal(pollIntervalMs, signal);
      }
    }

    throw new StellarKitError(
      StellarErrorCode.TX_EXPIRED,
      `Timed out waiting for Soroban transaction ${sendResp.hash} confirmation after ${maxAttempts} attempts.`,
      sendResp,
    );
  } catch (error) {
    throw mapStellarError(error);
  }
}
