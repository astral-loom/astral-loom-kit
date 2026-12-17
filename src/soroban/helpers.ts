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
import { verifyTransactionNetwork } from '../transactions/validation';
import {
  DEFAULT_MAX_NESTING_DEPTH,
  guardNestingDepth,
  isUnsafeKey,
  safeAssignKey,
} from '../security/sanitize';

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

export interface ScValDecodeOptions {
  /** Maximum nesting depth allowed when decoding `ScVec` / `ScMap` values. Defaults to `32`. */
  maxDepth?: number;
}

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

function assertValidContractId(contractId: string): void {
  if (typeof contractId !== 'string' || !StrKey.isValidContract(contractId)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid contractId "${String(contractId)}": expected a valid Stellar C... Soroban contract ID.`,
    );
  }
}

function assertValidSorobanSource(source: string): void {
  if (typeof source !== 'string' || !StrKey.isValidEd25519PublicKey(source)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid source address "${String(source)}": Soroban transactions require a valid Stellar G... Ed25519 public key.`,
    );
  }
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

    assertValidContractId(contractId);
    assertValidSorobanSource(source);

    if (typeof method !== 'string' || !method.trim()) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        'Invalid method: contract method name must be a non-empty string.',
      );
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
      if (
        typeof val !== 'string' ||
        (!StrKey.isValidEd25519PublicKey(val) &&
          !StrKey.isValidContract(val) &&
          !StrKey.isValidMed25519PublicKey(val))
      ) {
        throw new StellarKitError(
          StellarErrorCode.TRANSACTION_MALFORMED,
          `Invalid address "${String(val)}": Address ScVal requires a valid Stellar G..., M..., or C... StrKey.`,
        );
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

function safeDecodeScVal(val: xdr.ScVal, depth: number, maxDepth: number): unknown {
  if (val.type === 'scvVec') {
    guardNestingDepth(depth + 1, maxDepth, 'ScVal');
    return (val.value ?? []).map((item) => safeDecodeScVal(item, depth + 1, maxDepth));
  }

  if (val.type === 'scvMap') {
    guardNestingDepth(depth + 1, maxDepth, 'ScVal');
    const result: Record<string, unknown> = {};
    const seen = new Set<string>();

    for (const entry of val.value ?? []) {
      const decodedKey = safeDecodeScVal(entry.key, depth + 1, maxDepth);
      const prop = String(decodedKey);
      if (isUnsafeKey(prop)) {
        continue;
      }
      if (seen.has(prop)) {
        throw new StellarKitError(
          StellarErrorCode.TRANSACTION_MALFORMED,
          `ScMap has more than one key that converts to "${prop}".`,
        );
      }
      seen.add(prop);
      const decodedVal = safeDecodeScVal(entry.val, depth + 1, maxDepth);
      safeAssignKey(result, prop, decodedVal);
    }

    return result;
  }

  return scValToNative(val);
}

/**
 * Decodes a Soroban `xdr.ScVal` back into its native JavaScript representation
 * while guarding against prototype pollution and excessively nested payloads.
 */
export function scValToJs<T = unknown>(val: xdr.ScVal, options: ScValDecodeOptions = {}): T {
  try {
    const maxDepth = options.maxDepth ?? DEFAULT_MAX_NESTING_DEPTH;
    guardNestingDepth(0, maxDepth, 'ScVal');
    return safeDecodeScVal(val, 0, maxDepth) as T;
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
    // Validate network config and verify transaction passphrase before any RPC call
    getNetwork(network, rpcUrl ? { rpcUrl } : undefined);
    const tx = verifyTransactionNetwork(params.transaction, network) as Transaction;
    const server = params.server ?? createSorobanServer(network, rpcUrl);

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
