import {
  StrKey,
  type Horizon,
  type Memo,
  type rpc,
  type Transaction,
  type xdr,
} from '@stellar/stellar-sdk';
import {
  SIMULATION_SOURCE_ACCOUNT,
  createSorobanServer,
  getNetwork,
  type CustomNetworkName,
  type LoomRequestCache,
} from '../network';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import type { StellarKitHooks } from '../observability/hooks';
import type { TransactionPreconditionsInput } from '../transactions/helpers';
import type { WalletAdapter } from '../wallets/adapters';
import {
  buildInvokeContractTx,
  prepareContractTx,
  readContract,
  simulateContractCall,
  type SimulateContractResult,
  type SubmitAndPollResult,
} from './helpers';
import { invokeContractWithWallet, type InvokeContractPhase } from './invoke-workflow';

export interface SorobanContractClientOptions {
  contractId: string;
  network: CustomNetworkName;
  rpcUrl?: string | undefined;
  server?: rpc.Server | undefined;
  adapter?: WalletAdapter | undefined;
  horizonServer?: Horizon.Server | undefined;
}

export interface SorobanCallOptions {
  source?: string | undefined;
  sourceSequence?: string | undefined;
  fee?: string | undefined;
  timeout?: number | undefined;
  memo?: Memo | undefined;
  preconditions?: TransactionPreconditionsInput | undefined;
  rpcUrl?: string | undefined;
  server?: rpc.Server | undefined;
  signal?: AbortSignal | undefined;
  timeoutMs?: number | undefined;
  hooks?: StellarKitHooks | undefined;
  cache?: LoomRequestCache | undefined;
  cacheTtlMs?: number | undefined;
  pollIntervalMs?: number | undefined;
  maxAttempts?: number | undefined;
  autoRestore?: boolean | undefined;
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

async function resolveAdapterSource(adapter: WalletAdapter): Promise<string> {
  let publicKey: string | null = null;
  if (typeof adapter.getPublicKey === 'function') {
    publicKey = await adapter.getPublicKey();
  }
  if (!publicKey && typeof adapter.connect === 'function') {
    publicKey = await adapter.connect();
  }
  if (!publicKey || !StrKey.isValidEd25519PublicKey(publicKey)) {
    throw new StellarKitError(
      StellarErrorCode.BAD_AUTH,
      'Wallet adapter did not provide a valid Stellar public key.',
    );
  }
  return publicKey;
}

async function fetchSequence(server: rpc.Server, source: string): Promise<string> {
  const getAccount = server.getAccount;
  if (typeof getAccount !== 'function') {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'Soroban server does not support getAccount().',
    );
  }
  const account = await getAccount.call(server, source);
  return extractSequence(account);
}

/**
 * Stateful Soroban contract client that binds a contract ID, network, reusable
 * RPC server, optional Horizon server, and optional wallet adapter.
 */
export class SorobanContractClient {
  public readonly contractId: string;
  public readonly network: CustomNetworkName;
  public readonly rpcUrl?: string;
  public readonly server: rpc.Server;
  public readonly adapter?: WalletAdapter;
  public readonly horizonServer?: Horizon.Server;

  constructor(options: SorobanContractClientOptions) {
    try {
      if (
        !options ||
        typeof options.contractId !== 'string' ||
        !StrKey.isValidContract(options.contractId)
      ) {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          `Invalid Soroban contract ID: ${String(options?.contractId)}`,
        );
      }
      try {
        getNetwork(options.network);
      } catch (error) {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          `Unknown network: ${String(options.network)}`,
          error,
        );
      }
    } catch (error) {
      throw mapStellarError(error);
    }

    this.contractId = options.contractId;
    this.network = options.network;
    if (options.rpcUrl !== undefined) this.rpcUrl = options.rpcUrl;
    this.server = options.server ?? createSorobanServer(options.network, options.rpcUrl);
    if (options.adapter !== undefined) this.adapter = options.adapter;
    if (options.horizonServer !== undefined) this.horizonServer = options.horizonServer;
  }

  /** Returns a new client with the same configuration and the given wallet adapter. */
  withAdapter(adapter: WalletAdapter): SorobanContractClient {
    return new SorobanContractClient({
      contractId: this.contractId,
      network: this.network,
      ...(this.rpcUrl !== undefined ? { rpcUrl: this.rpcUrl } : {}),
      server: this.server,
      adapter,
      ...(this.horizonServer !== undefined ? { horizonServer: this.horizonServer } : {}),
    });
  }

  /** Executes a read-only contract simulation and returns the decoded value. */
  async read<T = unknown>(
    method: string,
    args: xdr.ScVal[] = [],
    opts: SorobanCallOptions = {},
  ): Promise<T> {
    try {
      return await readContract<T>({
        contractId: this.contractId,
        method,
        args,
        network: this.network,
        server: opts.server ?? this.server,
        ...(opts.source !== undefined ? { source: opts.source } : {}),
        ...(opts.rpcUrl !== undefined
          ? { rpcUrl: opts.rpcUrl }
          : this.rpcUrl !== undefined
            ? { rpcUrl: this.rpcUrl }
            : {}),
        ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
        ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
        ...(opts.hooks !== undefined ? { hooks: opts.hooks } : {}),
        ...(opts.cache !== undefined ? { cache: opts.cache } : {}),
        ...(opts.cacheTtlMs !== undefined ? { cacheTtlMs: opts.cacheTtlMs } : {}),
      });
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /** Simulates a contract call and returns the full simulation result. */
  async simulate<T = unknown>(
    method: string,
    args: xdr.ScVal[] = [],
    opts: SorobanCallOptions = {},
  ): Promise<SimulateContractResult<T>> {
    try {
      const transaction = buildInvokeContractTx({
        contractId: this.contractId,
        method,
        args,
        source: opts.source ?? SIMULATION_SOURCE_ACCOUNT,
        sourceSequence: opts.sourceSequence ?? '0',
        network: this.network,
        ...(opts.fee !== undefined ? { fee: opts.fee } : {}),
        ...(opts.timeout !== undefined ? { timeout: opts.timeout } : {}),
        ...(opts.memo !== undefined ? { memo: opts.memo } : {}),
        ...(opts.preconditions !== undefined ? { preconditions: opts.preconditions } : {}),
      });
      return await simulateContractCall<T>({
        transaction,
        network: this.network,
        server: opts.server ?? this.server,
        ...(opts.rpcUrl !== undefined
          ? { rpcUrl: opts.rpcUrl }
          : this.rpcUrl !== undefined
            ? { rpcUrl: this.rpcUrl }
            : {}),
        ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
        ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
        ...(opts.hooks !== undefined ? { hooks: opts.hooks } : {}),
        contractId: this.contractId,
        method,
      });
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /** Builds and assembles a transaction ready for signing. */
  async prepare(
    method: string,
    args: xdr.ScVal[] = [],
    opts: SorobanCallOptions = {},
  ): Promise<Transaction> {
    try {
      const explicitSource = opts.source;
      const resolvedSource =
        explicitSource ??
        (this.adapter ? await resolveAdapterSource(this.adapter) : SIMULATION_SOURCE_ACCOUNT);
      const server = opts.server ?? this.server;
      const sourceSequence =
        opts.sourceSequence ??
        (explicitSource === undefined && !this.adapter
          ? '0'
          : await fetchSequence(server, resolvedSource));
      return await prepareContractTx({
        contractId: this.contractId,
        method,
        args,
        source: resolvedSource,
        sourceSequence,
        network: this.network,
        server,
        ...(opts.rpcUrl !== undefined
          ? { rpcUrl: opts.rpcUrl }
          : this.rpcUrl !== undefined
            ? { rpcUrl: this.rpcUrl }
            : {}),
        ...(opts.fee !== undefined ? { fee: opts.fee } : {}),
        ...(opts.timeout !== undefined ? { timeout: opts.timeout } : {}),
        ...(opts.memo !== undefined ? { memo: opts.memo } : {}),
        ...(opts.preconditions !== undefined ? { preconditions: opts.preconditions } : {}),
        ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
        ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
        ...(opts.hooks !== undefined ? { hooks: opts.hooks } : {}),
      });
    } catch (error) {
      throw mapStellarError(error);
    }
  }

  /** Signs with the configured adapter, submits, and polls to confirmation. */
  async invoke<T = unknown>(
    method: string,
    args: xdr.ScVal[] = [],
    opts: SorobanCallOptions = {},
  ): Promise<SubmitAndPollResult<T>> {
    const adapter = this.adapter;
    if (!adapter) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'invoke() requires a connected wallet adapter. Use withAdapter() first.',
      );
    }
    return invokeContractWithWallet<T>({
      contractId: this.contractId,
      method,
      args,
      network: this.network,
      adapter,
      server: opts.server ?? this.server,
      ...(opts.source !== undefined ? { source: opts.source } : {}),
      ...(opts.sourceSequence !== undefined ? { sourceSequence: opts.sourceSequence } : {}),
      ...(opts.rpcUrl !== undefined
        ? { rpcUrl: opts.rpcUrl }
        : this.rpcUrl !== undefined
          ? { rpcUrl: this.rpcUrl }
          : {}),
      ...(opts.fee !== undefined ? { fee: opts.fee } : {}),
      ...(opts.timeout !== undefined ? { timeout: opts.timeout } : {}),
      ...(opts.memo !== undefined ? { memo: opts.memo } : {}),
      ...(opts.preconditions !== undefined ? { preconditions: opts.preconditions } : {}),
      ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
      ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}),
      ...(opts.hooks !== undefined ? { hooks: opts.hooks } : {}),
      ...(opts.pollIntervalMs !== undefined ? { pollIntervalMs: opts.pollIntervalMs } : {}),
      ...(opts.maxAttempts !== undefined ? { maxAttempts: opts.maxAttempts } : {}),
      ...(opts.autoRestore !== undefined ? { autoRestore: opts.autoRestore } : {}),
      ...(opts.onPhaseChange !== undefined ? { onPhaseChange: opts.onPhaseChange } : {}),
    });
  }
}
