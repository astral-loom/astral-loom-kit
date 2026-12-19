import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Operation,
  SorobanDataBuilder,
  StrKey,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from '@stellar/stellar-sdk';
import {
  CustomNetworkName,
  LoomRequestCache,
  SIMULATION_SOURCE_ACCOUNT,
  createSorobanServer,
  getNetwork,
} from '../network';
import { createManagedAbortContext } from '../network/abort';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { invokeHookSafely, type StellarKitHooks } from '../observability/hooks';
import { applyPreconditions, type CommonTxParams } from '../transactions/helpers';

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

export interface InvokeContractParams extends CommonTxParams {
  contractId: string;
  method: string;
  args?: xdr.ScVal[];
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

    return applyPreconditions(builder, params.preconditions, timeout).build();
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
  network: CustomNetworkName;
  rpcUrl?: string;
  server?: rpc.Server;
  signal?: AbortSignal;
  timeoutMs?: number;
  hooks?: StellarKitHooks;
  /** Optional metadata forwarded to observability hooks. */
  contractId?: string;
  /** Optional metadata forwarded to observability hooks. */
  method?: string;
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
  const abortCtx = createManagedAbortContext({
    signal: params.signal,
    timeoutMs: params.timeoutMs,
  });
  const { hooks } = params;
  const startTime = hooks ? Date.now() : 0;
  if (hooks?.onSimulationStart) {
    invokeHookSafely(hooks.onSimulationStart, {
      network: params.network,
      contractId: params.contractId,
      method: params.method,
      timestamp: startTime,
    });
  }
  try {
    abortCtx.throwIfAborted();
    const server = params.server ?? createSorobanServer(params.network, params.rpcUrl);
    const simResponse = await abortCtx.race(server.simulateTransaction(params.transaction));

    if (rpc.Api.isSimulationError(simResponse)) {
      throw mapStellarError(simResponse);
    }

    if (rpc.Api.isSimulationRestore(simResponse)) {
      if (hooks?.onSimulationEnd) {
        invokeHookSafely(hooks.onSimulationEnd, {
          network: params.network,
          status: 'restore',
          durationMs: Date.now() - startTime,
          minResourceFee: simResponse.minResourceFee,
          contractId: params.contractId,
          method: params.method,
        });
      }
      return {
        status: 'restore',
        minResourceFee: simResponse.minResourceFee,
        restorePreamble: simResponse.restorePreamble,
        simulation: simResponse,
      };
    }

    const retval = simResponse.result?.retval;
    if (hooks?.onSimulationEnd) {
      invokeHookSafely(hooks.onSimulationEnd, {
        network: params.network,
        status: 'success',
        durationMs: Date.now() - startTime,
        minResourceFee: simResponse.minResourceFee,
        contractId: params.contractId,
        method: params.method,
      });
    }
    return {
      status: 'success',
      minResourceFee: simResponse.minResourceFee,
      retval,
      decodedResult: retval ? scValToJs<T>(retval) : undefined,
      simulation: simResponse,
    };
  } catch (error) {
    const mapped = mapStellarError(error);
    if (hooks) {
      const durationMs = Date.now() - startTime;
      if (hooks.onSimulationEnd) {
        invokeHookSafely(hooks.onSimulationEnd, {
          network: params.network,
          status: 'error',
          durationMs,
          contractId: params.contractId,
          method: params.method,
          error: mapped,
        });
      }
      if (hooks.onError) {
        invokeHookSafely(hooks.onError, {
          network: params.network,
          operation: 'simulateContractCall',
          error: mapped,
          durationMs,
        });
      }
    }
    throw mapped;
  } finally {
    abortCtx.cleanup();
  }
}

export interface ReadContractParams {
  contractId: string;
  method: string;
  args?: xdr.ScVal[];
  network: CustomNetworkName;
  source?: string;
  rpcUrl?: string;
  server?: rpc.Server;
  /** Optional request cache for deduplicating and caching read-only calls. */
  cache?: LoomRequestCache;
  /** Optional per-call TTL override in milliseconds when `cache` is provided. */
  cacheTtlMs?: number;
  /** Optional AbortSignal to cancel the read-only simulation. */
  signal?: AbortSignal;
  timeoutMs?: number;
  hooks?: StellarKitHooks;
}

function deriveReadContractCacheKey(params: ReadContractParams): string {
  const encodedArgs = (params.args ?? []).map((arg) => arg.toXDR('base64')).join(',');
  return `readContract:${params.network}:${params.contractId}:${params.method.trim()}:[${encodedArgs}]`;
}

/**
 * Executes a read-only Soroban contract call via simulation (no wallet signature
 * or on-chain fee required) and returns the decoded native JS value.
 */
export async function readContract<T = unknown>(params: ReadContractParams): Promise<T> {
  const executeRead = async (): Promise<T> => {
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
      signal: params.signal,
      timeoutMs: params.timeoutMs,
      hooks: params.hooks,
      contractId: params.contractId,
      method: params.method,
    });

    if (sim.status === 'restore') {
      throw new StellarKitError(
        StellarErrorCode.RESTORE_REQUIRED,
        'Soroban contract data has expired and must be restored before reading.',
        sim.simulation,
      );
    }

    return sim.decodedResult as T;
  };

  try {
    if (params.cache) {
      const cacheKey = deriveReadContractCacheKey(params);
      return await params.cache.getOrFetch<T>(cacheKey, executeRead, params.cacheTtlMs);
    }
    return await executeRead();
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface PrepareContractTxParams extends InvokeContractParams {
  rpcUrl?: string;
  server?: rpc.Server;
  signal?: AbortSignal;
  timeoutMs?: number;
  hooks?: StellarKitHooks;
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
      signal: params.signal,
      timeoutMs: params.timeoutMs,
      hooks: params.hooks,
      contractId: params.contractId,
      method: params.method,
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

export interface SimulateWithCustomFootprintParams {
  transaction: Transaction;
  network: NetworkName;
  rpcUrl?: string;
  server?: rpc.Server;
  extraReadOnly?: xdr.LedgerKey[];
  extraReadWrite?: xdr.LedgerKey[];
  authOverrides?: xdr.SorobanAuthorizationEntry[];
  signal?: AbortSignal;
  timeoutMs?: number;
  hooks?: StellarKitHooks;
}

export interface SimulateWithCustomFootprintResult {
  transaction: Transaction;
  transactionData: xdr.SorobanTransactionData;
  simulation: rpc.Api.SimulateTransactionSuccessResponse;
}

/**
 * Merges extra ledger keys into a Soroban transaction footprint. Duplicate keys
 * are removed and keys that appear in both read-only and read-write sets are
 * promoted to read-write.
 */
export function mergeFootprintKeys(
  txData: xdr.SorobanTransactionData,
  extraReadOnly: xdr.LedgerKey[] = [],
  extraReadWrite: xdr.LedgerKey[] = [],
): xdr.SorobanTransactionData {
  try {
    const readWrite = new Map<string, xdr.LedgerKey>();
    const readOnly = new Map<string, xdr.LedgerKey>();
    const addReadWrite = (keys: xdr.LedgerKey[]) => {
      for (const key of keys) readWrite.set(key.toXDR('base64'), key);
    };
    addReadWrite(txData.resources.footprint.readWrite);
    addReadWrite(extraReadWrite);
    for (const key of [...txData.resources.footprint.readOnly, ...extraReadOnly]) {
      const id = key.toXDR('base64');
      if (!readWrite.has(id)) readOnly.set(id, key);
    }
    for (const id of readWrite.keys()) readOnly.delete(id);
    return new xdr.SorobanTransactionData({
      ext: txData.ext,
      resources: new xdr.SorobanResources({
        footprint: new xdr.LedgerFootprint({
          readOnly: [...readOnly.values()],
          readWrite: [...readWrite.values()],
        }),
        instructions: txData.resources.instructions,
        diskReadBytes: txData.resources.diskReadBytes,
        writeBytes: txData.resources.writeBytes,
      }),
      resourceFee: txData.resourceFee,
    });
  } catch (error) {
    throw mapStellarError(error);
  }
}

function resolveSorobanTransactionData(value: unknown): xdr.SorobanTransactionData {
  if (value instanceof xdr.SorobanTransactionData) {
    return value;
  }
  if (typeof value === 'string') {
    return SorobanDataBuilder.fromXdr(value);
  }
  if (value && typeof (value as { build?: unknown }).build === 'function') {
    return (value as { build: () => xdr.SorobanTransactionData }).build();
  }
  throw new StellarKitError(
    StellarErrorCode.INVALID_INPUT,
    'Simulation response did not include valid Soroban transaction data.',
  );
}

/**
 * Simulates a Soroban transaction and assembles it after extending the
 * footprint with extra ledger keys and optionally replacing auth entries.
 */
export async function simulateWithCustomFootprint(
  params: SimulateWithCustomFootprintParams,
): Promise<SimulateWithCustomFootprintResult> {
  const abortCtx = createManagedAbortContext({
    signal: params.signal,
    timeoutMs: params.timeoutMs,
  });
  try {
    abortCtx.throwIfAborted();
    const server = params.server ?? createSorobanServer(params.network, params.rpcUrl);
    const sim = await abortCtx.race(server.simulateTransaction(params.transaction));
    if (rpc.Api.isSimulationError(sim)) {
      throw mapStellarError(sim);
    }
    if (rpc.Api.isSimulationRestore(sim)) {
      throw new StellarKitError(
        StellarErrorCode.RESTORE_REQUIRED,
        'Soroban contract data has expired and must be restored before invocation.',
        sim,
      );
    }
    const baseData = resolveSorobanTransactionData(sim.transactionData);
    const mergedData = mergeFootprintKeys(baseData, params.extraReadOnly, params.extraReadWrite);
    const success = {
      ...sim,
      transactionData: new SorobanDataBuilder(mergedData),
    } as rpc.Api.SimulateTransactionSuccessResponse;
    let assembled = rpc.assembleTransaction(params.transaction, success).build();
    if (params.authOverrides) {
      const op = assembled.operations[0];
      if (!op || op.type !== 'invokeHostFunction') {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'Auth overrides are only supported for invokeHostFunction transactions.',
        );
      }
      const builder = TransactionBuilder.cloneFrom(assembled, {
        fee: assembled.fee,
        networkPassphrase: assembled.networkPassphrase,
      })
        .clearOperations()
        .addOperation(
          Operation.invokeHostFunction({
            source: op.source,
            func: op.func,
            auth: params.authOverrides,
          }),
        )
        .setSorobanData(mergedData);
      assembled = builder.build();
    }
    return {
      transaction: assembled,
      transactionData: mergedData,
      simulation: success,
    };
  } catch (error) {
    throw mapStellarError(error);
  } finally {
    abortCtx.cleanup();
  }
}

export interface SubmitAndPollParams {
  /** Signed Stellar transaction or base64 XDR envelope. */
  transaction: Transaction | string;
  network: CustomNetworkName;
  rpcUrl?: string;
  server?: rpc.Server;
  /** Polling interval in milliseconds. Defaults to 1000ms. */
  pollIntervalMs?: number;
  /** Maximum number of poll attempts before timing out. Defaults to 30. */
  maxAttempts?: number;
  signal?: AbortSignal;
  timeoutMs?: number;
  hooks?: StellarKitHooks;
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
  const abortCtx = createManagedAbortContext({
    signal: params.signal,
    timeoutMs: params.timeoutMs,
  });
  const { hooks } = params;
  const startTime = hooks ? Date.now() : 0;
  let submittedHash: string | undefined;
  try {
    abortCtx.throwIfAborted();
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

    const sendResp = await abortCtx.race(server.sendTransaction(tx));
    if (sendResp.status === 'ERROR') {
      throw new StellarKitError(
        StellarErrorCode.SIMULATION_FAILED,
        `Transaction submission rejected by Soroban RPC (status: ${sendResp.status}).`,
        sendResp,
      );
    }

    submittedHash = sendResp.hash;
    if (hooks?.onTxSubmitted) {
      invokeHookSafely(hooks.onTxSubmitted, {
        network,
        hash: sendResp.hash,
        timestamp: Date.now(),
      });
    }

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      abortCtx.throwIfAborted();
      const statusResp = await abortCtx.race(server.getTransaction(sendResp.hash));

      if (statusResp.status === rpc.Api.GetTransactionStatus.SUCCESS) {
        const returnValue = statusResp.returnValue;
        if (hooks?.onTxConfirmed) {
          invokeHookSafely(hooks.onTxConfirmed, {
            network,
            hash: sendResp.hash,
            ledger: statusResp.ledger,
            durationMs: Date.now() - startTime,
            status: 'SUCCESS',
          });
        }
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
        await abortCtx.sleep(pollIntervalMs);
      }
    }

    throw new StellarKitError(
      StellarErrorCode.TX_EXPIRED,
      `Timed out waiting for Soroban transaction ${sendResp.hash} confirmation after ${maxAttempts} attempts.`,
      sendResp,
    );
  } catch (error) {
    const mapped = mapStellarError(error);
    if (hooks?.onError) {
      invokeHookSafely(hooks.onError, {
        network: params.network,
        operation: 'submitAndPollTx',
        error: mapped,
        durationMs: Date.now() - startTime,
        hash: submittedHash,
      });
    }
    throw mapped;
  } finally {
    abortCtx.cleanup();
  }
}
