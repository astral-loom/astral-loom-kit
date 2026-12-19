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
import type { WalletAdapter } from '../wallets/adapters';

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
  args?: xdr.ScVal[] | undefined;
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
  rpcUrl?: string | undefined;
  server?: rpc.Server | undefined;
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
  hooks?: StellarKitHooks | undefined;
  /** Optional metadata forwarded to observability hooks. */
  contractId?: string;
  /** Optional metadata forwarded to observability hooks. */
  method?: string;
}

export type SimulateContractResult<T = unknown> =
  | {
      status: 'success';
      minResourceFee: string;
      retval?: xdr.ScVal | undefined;
      decodedResult?: T | undefined;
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
      decodedResult: retval !== undefined ? scValToJs<T>(retval) : undefined,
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
  args?: xdr.ScVal[] | undefined;
  network: CustomNetworkName;
  source?: string | undefined;
  rpcUrl?: string | undefined;
  server?: rpc.Server | undefined;
  /** Optional request cache for deduplicating and caching read-only calls. */
  cache?: LoomRequestCache;
  /** Optional per-call TTL override in milliseconds when `cache` is provided. */
  cacheTtlMs?: number;
  /** Optional AbortSignal to cancel the read-only simulation. */
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
  hooks?: StellarKitHooks | undefined;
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
  network: CustomNetworkName;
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
            ...(op.source && { source: op.source }),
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
  returnValue?: xdr.ScVal | undefined;
  decodedResult?: T | undefined;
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
          decodedResult: returnValue !== undefined ? scValToJs<T>(returnValue) : undefined,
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

export type ExtendFootprintDurability = 'instance' | 'persistent' | 'code';

export interface ExtendFootprintEntry {
  contractId: string;
  durability: ExtendFootprintDurability;
  /** Storage key for persistent entries, or the wasm hash (bytes ScVal) for code entries. */
  key?: xdr.ScVal;
  /** Hex string or raw 32-byte wasm hash for `code` durability entries. */
  wasmHash?: string | Uint8Array;
}

export interface BuildExtendFootprintTtlParams extends CommonTxParams {
  /** Raw ledger keys whose TTL should be extended. */
  ledgerKeys?: xdr.LedgerKey[];
  /** Ergonomic alternative to `ledgerKeys`. */
  entries?: ExtendFootprintEntry[];
  /** Number of ledgers to extend the TTL to. Must be positive. */
  extendTo: number;
  rpcUrl?: string;
  server?: rpc.Server;
}

function parseWasmHash(hash: string | Uint8Array): Buffer {
  if (typeof hash === 'string') {
    const normalized = hash.startsWith('0x') || hash.startsWith('0X') ? hash.slice(2) : hash;
    if (!/^[0-9a-fA-F]{64}$/.test(normalized)) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'wasmHash must be a 32-byte hex string.',
      );
    }
    return Buffer.from(normalized, 'hex');
  }
  if (hash instanceof Uint8Array && hash.length === 32) {
    return Buffer.from(hash);
  }
  throw new StellarKitError(
    StellarErrorCode.INVALID_INPUT,
    'wasmHash must be a 32-byte Uint8Array or hex string.',
  );
}

function entryToLedgerKey(entry: ExtendFootprintEntry): xdr.LedgerKey {
  if (!StrKey.isValidContract(entry.contractId) && entry.durability !== 'code') {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `Invalid Soroban contract ID: ${entry.contractId}`,
    );
  }
  if (entry.durability === 'instance') {
    return xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(entry.contractId).toScAddress(),
        key: xdr.ScVal.scvLedgerKeyContractInstance(),
        durability: xdr.ContractDataDurability.persistent,
      }),
    );
  }
  if (entry.durability === 'persistent') {
    if (!entry.key) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Persistent extendFootprintTtl entries require a storage key ScVal.',
      );
    }
    return xdr.LedgerKey.contractData(
      new xdr.LedgerKeyContractData({
        contract: new Address(entry.contractId).toScAddress(),
        key: entry.key,
        durability: xdr.ContractDataDurability.persistent,
      }),
    );
  }
  if (entry.durability === 'code') {
    let hash: Buffer;
    if (entry.wasmHash !== undefined) {
      hash = parseWasmHash(entry.wasmHash);
    } else if (entry.key && (entry.key as { type?: string }).type === 'scvBytes') {
      hash = Buffer.from((entry.key as unknown as { bytes: Uint8Array }).bytes);
      if (hash.length !== 32) {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'Contract code key ScVal must contain a 32-byte wasm hash.',
        );
      }
    } else {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'Contract code entries require a wasmHash or bytes key ScVal.',
      );
    }
    return xdr.LedgerKey.contractCode(new xdr.LedgerKeyContractCode({ hash }));
  }
  throw new StellarKitError(
    StellarErrorCode.INVALID_INPUT,
    `Unsupported durability: ${String(entry.durability)}`,
  );
}

/**
 * Builds an unsigned `extendFootprintTtl` transaction with the supplied ledger
 * keys in its read-only footprint.
 */
export function buildExtendFootprintTtlTx(params: BuildExtendFootprintTtlParams): Transaction {
  try {
    const { source, sourceSequence, network, fee, timeout, memo, extendTo } = params;
    if (!Number.isSafeInteger(extendTo) || extendTo <= 0 || extendTo > 0xffffffff) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'extendTo must be a positive uint32 ledger count.',
      );
    }
    const hasRawKeys = Array.isArray(params.ledgerKeys) && params.ledgerKeys.length > 0;
    const hasEntries = Array.isArray(params.entries) && params.entries.length > 0;
    if (!hasRawKeys && !hasEntries) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'extendFootprintTtl requires at least one ledger key or entry.',
      );
    }
    const ledgerKeys = hasRawKeys
      ? (params.ledgerKeys as xdr.LedgerKey[])
      : (params.entries as ExtendFootprintEntry[]).map(entryToLedgerKey);

    const networkConfig = getNetwork(network);
    const account = new Account(source, sourceSequence);
    const sorobanData = new SorobanDataBuilder().setFootprint(ledgerKeys, []).build();
    const builder = new TransactionBuilder(account, {
      fee: fee || BASE_FEE,
      networkPassphrase: networkConfig.networkPassphrase,
    })
      .addOperation(Operation.extendFootprintTtl({ extendTo }))
      .setSorobanData(sorobanData);

    if (memo) {
      builder.addMemo(memo);
    }

    return applyPreconditions(builder, params.preconditions, timeout).build();
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface PrepareExtendFootprintTtlParams extends BuildExtendFootprintTtlParams {
  signal?: AbortSignal;
  timeoutMs?: number;
  hooks?: StellarKitHooks;
}

/**
 * Builds, simulates, and assembles an `extendFootprintTtl` transaction ready
 * for wallet signing.
 */
export async function prepareExtendFootprintTtlTx(
  params: PrepareExtendFootprintTtlParams,
): Promise<Transaction> {
  try {
    const server = params.server ?? createSorobanServer(params.network, params.rpcUrl);
    const unsignedTx = buildExtendFootprintTtlTx(params);
    const sim = await simulateContractCall({
      transaction: unsignedTx,
      network: params.network,
      server,
      ...(params.signal !== undefined ? { signal: params.signal } : {}),
      ...(params.timeoutMs !== undefined ? { timeoutMs: params.timeoutMs } : {}),
      ...(params.hooks !== undefined ? { hooks: params.hooks } : {}),
    });

    if (sim.status === 'restore') {
      throw new StellarKitError(
        StellarErrorCode.RESTORE_REQUIRED,
        'Soroban contract data has expired and must be restored before extending TTL.',
        sim.simulation,
      );
    }

    return rpc.assembleTransaction(unsignedTx, sim.simulation).build();
  } catch (error) {
    throw mapStellarError(error);
  }
}

export type RestorePreamble = rpc.Api.SimulateTransactionRestoreResponse['restorePreamble'];

export interface BuildRestoreFootprintTxParams {
  source: string;
  sourceSequence: string;
  network: CustomNetworkName;
  restorePreamble: RestorePreamble | { minResourceFee: string | number; transactionData: unknown };
  fee?: string;
  timeout?: number;
}

/**
 * Builds a Soroban `restoreFootprint` transaction from a simulation restore preamble.
 * The returned transaction includes the required Soroban data and minimum resource fee.
 */
export function buildRestoreFootprintTx(params: BuildRestoreFootprintTxParams): Transaction {
  try {
    const { source, sourceSequence, network, restorePreamble, fee, timeout } = params;
    if (!restorePreamble) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'restorePreamble is required to build a restoreFootprint transaction.',
      );
    }

    const networkConfig = getNetwork(network);
    const minResourceFee = (restorePreamble as { minResourceFee?: string | number }).minResourceFee;
    if (minResourceFee === undefined || minResourceFee === null || minResourceFee === '') {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'restorePreamble.minResourceFee is required to build a restoreFootprint transaction.',
      );
    }

    const txData = resolveSorobanTransactionData(
      (restorePreamble as { transactionData?: unknown }).transactionData,
    );
    const account = new Account(source, sourceSequence);
    const minFee = BigInt(String(minResourceFee));
    const requestedFee = BigInt(fee ?? BASE_FEE);
    const finalFee = (requestedFee > minFee ? requestedFee : minFee).toString();

    const builder = new TransactionBuilder(account, {
      fee: finalFee,
      networkPassphrase: networkConfig.networkPassphrase,
    })
      .setSorobanData(txData)
      .addOperation(Operation.restoreFootprint({}));

    return applyPreconditions(builder, undefined, timeout).build();
  } catch (error) {
    throw mapStellarError(error);
  }
}

export interface PrepareAndRestoreContractTxParams extends PrepareContractTxParams {
  /** Callback that signs the restore transaction and returns signed XDR. */
  onRestoreRequired?: (restoreTx: Transaction, preamble: RestorePreamble) => Promise<string>;
  /** Wallet adapter used to sign the restore transaction when no callback is provided. */
  adapter?: WalletAdapter;
  /** Alias for `adapter`. */
  walletAdapter?: WalletAdapter;
  pollIntervalMs?: number;
  maxPollAttempts?: number;
}

export interface PrepareAndRestoreContractTxResult {
  preparedTx: Transaction;
  restored: boolean;
  restoreReceipt?: SubmitAndPollResult;
}

function resolveRestorePreamble(error: unknown): RestorePreamble | undefined {
  if (!(error instanceof StellarKitError) || error.code !== StellarErrorCode.RESTORE_REQUIRED) {
    return undefined;
  }
  const original = error.originalError as
    | {
        restorePreamble?: RestorePreamble;
        simulation?: { restorePreamble?: RestorePreamble };
      }
    | undefined;
  return original?.restorePreamble ?? original?.simulation?.restorePreamble;
}

function resolveSorobanData(
  transactionData: RestorePreamble['transactionData'] | undefined,
): xdr.SorobanTransactionData {
  if (transactionData && typeof (transactionData as { build?: unknown }).build === 'function') {
    return (transactionData as SorobanDataBuilder).build();
  }
  if (transactionData) {
    return new SorobanDataBuilder(
      transactionData as unknown as string | Uint8Array | xdr.SorobanTransactionData,
    ).build();
  }
  return new SorobanDataBuilder().build();
}

async function loadSourceAccount(
  server: rpc.Server,
  source: string,
  fallbackSequence?: string,
): Promise<Account> {
  const getAccount = (server as Partial<rpc.Server>).getAccount;
  if (typeof getAccount === 'function') {
    const account = await getAccount.call(server, source);
    return new Account(source, account.sequenceNumber());
  }
  if (fallbackSequence === undefined) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'Unable to refresh the source account sequence for restoration.',
    );
  }
  return new Account(source, fallbackSequence);
}

/**
 * Prepares a Soroban contract invocation and transparently restores archived
 * state once when simulation reports that restoration is required.
 */
export async function prepareAndRestoreContractTx(
  params: PrepareAndRestoreContractTxParams,
): Promise<PrepareAndRestoreContractTxResult> {
  try {
    const server = params.server ?? createSorobanServer(params.network, params.rpcUrl);
    try {
      const preparedTx = await prepareContractTx({ ...params, server });
      return { preparedTx, restored: false };
    } catch (error) {
      const preamble = resolveRestorePreamble(error);
      if (!preamble) {
        throw error;
      }

      const signRestore =
        params.onRestoreRequired ??
        ((params.adapter ?? params.walletAdapter)
          ? (tx: Transaction) =>
              (params.adapter ?? params.walletAdapter)!.signTransaction(tx, params.network)
          : undefined);
      if (!signRestore) {
        throw new StellarKitError(
          StellarErrorCode.RESTORE_REQUIRED,
          'Restore is required but no onRestoreRequired callback or wallet adapter was provided.',
          error,
        );
      }

      const networkConfig = getNetwork(params.network);
      const restoreAccount = await loadSourceAccount(server, params.source, params.sourceSequence);
      const restoreTx = new TransactionBuilder(restoreAccount, {
        fee: BASE_FEE,
        networkPassphrase: networkConfig.networkPassphrase,
      })
        .addOperation(Operation.restoreFootprint({}))
        .setSorobanData(resolveSorobanData(preamble.transactionData))
        .setTimeout(params.timeout ?? 180)
        .build();

      let signedRestoreXdr: string;
      try {
        signedRestoreXdr = await signRestore(restoreTx, preamble);
      } catch (signError) {
        throw mapStellarError(signError);
      }

      const restoreReceipt = await submitAndPollTx({
        transaction: signedRestoreXdr,
        network: params.network,
        server,
        pollIntervalMs: params.pollIntervalMs ?? 1000,
        maxAttempts: params.maxPollAttempts ?? 30,
        ...(params.signal !== undefined ? { signal: params.signal } : {}),
        ...(params.timeoutMs !== undefined ? { timeoutMs: params.timeoutMs } : {}),
      });

      let refreshedSequence: string;
      try {
        const refreshedAccount = await loadSourceAccount(
          server,
          params.source,
          restoreAccount.sequenceNumber(),
        );
        const refreshed = refreshedAccount.sequenceNumber();
        refreshedSequence =
          refreshed === restoreAccount.sequenceNumber()
            ? (BigInt(refreshed) + 1n).toString()
            : refreshed;
      } catch {
        refreshedSequence = (BigInt(restoreAccount.sequenceNumber()) + 1n).toString();
      }

      const preparedTx = await prepareContractTx({
        ...params,
        server,
        sourceSequence: refreshedSequence,
      });
      return { preparedTx, restored: true, restoreReceipt };
    }
  } catch (error) {
    throw mapStellarError(error);
  }
}

/** Phases of a Soroban mutation. */
export type SorobanInvokePhase =
  'idle' | 'simulating' | 'awaiting_signature' | 'submitting' | 'polling' | 'success' | 'error';

export interface InvokeContractWithWalletParams extends InvokeContractParams {
  onPhaseChange?: (phase: SorobanInvokePhase) => void;
  signal?: AbortSignal;
}

/** Default invoker for Soroban contract calls (stub implementation). */
export function invokeContractWithWallet<T = unknown>(
  _params: InvokeContractWithWalletParams,
): Promise<SubmitAndPollResult<T>> {
  return Promise.resolve({
    hash: '',
    status: 'SUCCESS',
    ledger: 0,
    decodedResult: undefined,
    response: {} as SubmitAndPollResult<T>['response'],
  });
}
