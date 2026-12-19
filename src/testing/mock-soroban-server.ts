import {
  FeeBumpTransaction,
  SorobanDataBuilder,
  Transaction,
  rpc,
  xdr,
} from '@stellar/stellar-sdk';

/** Soroban RPC methods tracked by {@link MockSorobanServer}. */
export type MockSorobanMethod = 'simulateTransaction' | 'sendTransaction' | 'getTransaction';

/** A single recorded call made against a {@link MockSorobanServer}. */
export interface MockSorobanCall {
  method: MockSorobanMethod;
  args: unknown[];
}

export type MockSorobanDataInput = SorobanDataBuilder | xdr.SorobanTransactionData | string;

export type MockSorobanSimulationStatus = 'success' | 'restore' | 'error';

/** Scriptable simulation response options for {@link MockSorobanServer}. */
export interface MockSorobanSimulationOptions {
  /** Simulation outcome. Defaults to `'error'` when `error` is set, otherwise `'success'`. */
  status?: MockSorobanSimulationStatus;
  id?: string;
  latestLedger?: number;
  /** Returned contract value for successful/restore simulations. */
  retval?: xdr.ScVal;
  /** Alias for `retval`. */
  returnValue?: xdr.ScVal;
  auth?: xdr.SorobanAuthorizationEntry[];
  events?: rpc.Api.SimulateTransactionSuccessResponse['events'];
  minResourceFee?: string;
  restoreMinResourceFee?: string;
  transactionData?: MockSorobanDataInput;
  restoreTransactionData?: MockSorobanDataInput;
  stateChanges?: rpc.Api.SimulateTransactionSuccessResponse['stateChanges'];
  /** Error text for `status: 'error'` simulations. */
  error?: string;
  /** Restore preamble options when `status: 'restore'`. */
  restorePreamble?: {
    minResourceFee?: string;
    transactionData?: MockSorobanDataInput;
  };
}

export type MockSorobanSimulationInput =
  MockSorobanSimulationOptions | rpc.Api.SimulateTransactionResponse;

export type MockSorobanPollStatus = 'NOT_FOUND' | 'SUCCESS' | 'FAILED';

/** Scriptable `getTransaction` response options for {@link MockSorobanServer}. */
export interface MockSorobanPollOptions {
  status?: MockSorobanPollStatus;
  ledger?: number;
  /** Return value included on `SUCCESS` responses. */
  returnValue?: xdr.ScVal;
  /** Alias for `returnValue`. */
  retval?: xdr.ScVal;
  txHash?: string;
  latestLedger?: number;
  latestLedgerCloseTime?: number;
  oldestLedger?: number;
  oldestLedgerCloseTime?: number;
  createdAt?: number;
  applicationOrder?: number;
  feeBump?: boolean;
}

export type MockSorobanPollInput = MockSorobanPollOptions | rpc.Api.GetTransactionResponse;

/** Scriptable `sendTransaction` response options for {@link MockSorobanServer}. */
export interface MockSorobanSendOptions {
  status?: rpc.Api.SendTransactionStatus;
  hash?: string;
  latestLedger?: number;
  latestLedgerCloseTime?: number;
  errorResult?: rpc.Api.SendTransactionResponse['errorResult'];
  diagnosticEvents?: rpc.Api.SendTransactionResponse['diagnosticEvents'];
}

export type MockSorobanSendInput = MockSorobanSendOptions | rpc.Api.SendTransactionResponse;

export type MockSorobanSendHandler = (
  transaction: Transaction | FeeBumpTransaction,
) => MockSorobanSendInput | Promise<MockSorobanSendInput>;

/** Configuration accepted by {@link MockSorobanServer}. */
export interface MockSorobanServerOptions {
  /** RPC URL assigned to the underlying `rpc.Server`. Defaults to testnet. */
  url?: string;
  /** Latest ledger reported by mock responses. Defaults to `1`. */
  latestLedger?: number;
  /** Default simulation response, or an array of responses played in order. */
  simulation?: MockSorobanSimulationInput | MockSorobanSimulationInput[];
  /** Alias for `simulation`. */
  simulations?: MockSorobanSimulationInput | MockSorobanSimulationInput[];
  /** Default send response, an array of responses, or a handler. */
  sendTransaction?: MockSorobanSendInput | MockSorobanSendInput[] | MockSorobanSendHandler;
  /** Default poll responses or an array of responses played in order. */
  pollResponses?: MockSorobanPollInput[];
  /** Alias for `pollResponses`. */
  getTransactionResponses?: MockSorobanPollInput[];
  /** Shorthand for poll response statuses such as `['NOT_FOUND', 'SUCCESS']`. */
  pollStatuses?: MockSorobanPollStatus[];
  /** Fixed transaction hash returned by `sendTransaction`. Defaults to the transaction hash. */
  transactionHash?: string;
  /** Alias for `transactionHash`. */
  hash?: string;
}

interface MockSorobanContext {
  latestLedger: number;
  hash: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function toSorobanDataBuilder(value: MockSorobanDataInput | undefined): SorobanDataBuilder {
  if (value instanceof SorobanDataBuilder) {
    return value;
  }
  if (isRecord(value) && typeof value.build === 'function') {
    return value as unknown as SorobanDataBuilder;
  }
  return new SorobanDataBuilder(value as string | xdr.SorobanTransactionData | undefined);
}

function isFullSimulationResponse(
  value: MockSorobanSimulationInput,
): value is rpc.Api.SimulateTransactionResponse {
  if (!isRecord(value)) {
    return false;
  }
  if (value._parsed === true) {
    return true;
  }
  if ('status' in value) {
    return false;
  }
  const looksLikeSuccess =
    'transactionData' in value &&
    'minResourceFee' in value &&
    ('result' in value || 'restorePreamble' in value);
  const looksLikeError =
    'error' in value &&
    'events' in value &&
    'latestLedger' in value &&
    !('retval' in value) &&
    !('returnValue' in value);
  return looksLikeSuccess || looksLikeError;
}

function normalizeSimulation(
  input: MockSorobanSimulationInput,
  context: MockSorobanContext,
): rpc.Api.SimulateTransactionResponse {
  if (isFullSimulationResponse(input)) {
    return input;
  }

  const options = input as MockSorobanSimulationOptions;
  const hasError = typeof options.error === 'string' && options.error.length > 0;
  const status: MockSorobanSimulationStatus =
    options.status ?? (hasError ? 'error' : options.restorePreamble ? 'restore' : 'success');
  const base = {
    id: options.id ?? 'mock-simulation-1',
    latestLedger: options.latestLedger ?? context.latestLedger,
    events: options.events ?? [],
    _parsed: true,
  };

  if (status === 'error') {
    const response: rpc.Api.SimulateTransactionErrorResponse = {
      ...base,
      error: options.error ?? 'HostError: Error(Contract, #4)',
    };
    return response;
  }

  const retval = options.retval ?? options.returnValue ?? xdr.ScVal.scvVoid();
  const result: rpc.Api.SimulateHostFunctionResult = {
    auth: options.auth ?? [],
    retval,
  };
  const minResourceFee = options.minResourceFee ?? '100';
  const transactionData =
    options.transactionData !== undefined
      ? toSorobanDataBuilder(options.transactionData)
      : new SorobanDataBuilder().setResourceFee(minResourceFee);
  const success: rpc.Api.SimulateTransactionSuccessResponse = {
    ...base,
    transactionData,
    minResourceFee,
    result,
    ...(options.stateChanges ? { stateChanges: options.stateChanges } : {}),
  };

  if (status === 'restore') {
    const restoreMinResourceFee =
      options.restorePreamble?.minResourceFee ??
      options.restoreMinResourceFee ??
      options.minResourceFee ??
      '100';
    const restoreTransactionDataInput =
      options.restorePreamble?.transactionData ?? options.restoreTransactionData;
    const restoreTransactionData =
      restoreTransactionDataInput !== undefined
        ? toSorobanDataBuilder(restoreTransactionDataInput)
        : new SorobanDataBuilder().setResourceFee(restoreMinResourceFee);
    const restore: rpc.Api.SimulateTransactionRestoreResponse = {
      ...success,
      result,
      restorePreamble: {
        minResourceFee: restoreMinResourceFee,
        transactionData: restoreTransactionData,
      },
    };
    return restore;
  }

  return success;
}

function normalizeSendResponse(
  input: MockSorobanSendInput,
  context: MockSorobanContext,
): rpc.Api.SendTransactionResponse {
  const raw = input as Partial<rpc.Api.SendTransactionResponse> & MockSorobanSendOptions;
  const response: rpc.Api.SendTransactionResponse = {
    status: raw.status ?? 'PENDING',
    hash: raw.hash ?? context.hash,
    latestLedger: raw.latestLedger ?? context.latestLedger,
    latestLedgerCloseTime: raw.latestLedgerCloseTime ?? 0,
    ...(raw.errorResult ? { errorResult: raw.errorResult } : {}),
    ...(raw.diagnosticEvents ? { diagnosticEvents: raw.diagnosticEvents } : {}),
  };
  return response;
}

function isFullPollResponse(input: MockSorobanPollInput): boolean {
  if (!isRecord(input)) {
    return false;
  }
  return 'envelopeXdr' in input || 'stateChanges' in input || 'diagnosticEventsXdr' in input;
}

function normalizePollResponse(
  input: MockSorobanPollInput,
  context: MockSorobanContext,
): rpc.Api.GetTransactionResponse {
  if (isFullPollResponse(input)) {
    return input as rpc.Api.GetTransactionResponse;
  }

  const options = input as MockSorobanPollOptions;
  const status = (options.status ?? rpc.Api.GetTransactionStatus.NOT_FOUND) as
    | rpc.Api.GetTransactionStatus.NOT_FOUND
    | rpc.Api.GetTransactionStatus.SUCCESS
    | rpc.Api.GetTransactionStatus.FAILED;
  const latestLedger = options.latestLedger ?? context.latestLedger;
  const base = {
    status,
    txHash: options.txHash ?? context.hash,
    latestLedger,
    latestLedgerCloseTime: options.latestLedgerCloseTime ?? 0,
    oldestLedger: options.oldestLedger ?? Math.max(0, latestLedger - 5),
    oldestLedgerCloseTime: options.oldestLedgerCloseTime ?? 0,
  };

  if (status === rpc.Api.GetTransactionStatus.NOT_FOUND) {
    const notFound: rpc.Api.GetMissingTransactionResponse = {
      ...base,
      status: rpc.Api.GetTransactionStatus.NOT_FOUND,
    };
    return notFound;
  }

  const ledger = options.ledger ?? latestLedger;
  const common = {
    ...base,
    ledger,
    createdAt: options.createdAt ?? 0,
    applicationOrder: options.applicationOrder ?? 0,
    feeBump: options.feeBump ?? false,
    envelopeXdr: undefined as unknown as rpc.Api.GetSuccessfulTransactionResponse['envelopeXdr'],
    resultXdr: undefined as unknown as rpc.Api.GetSuccessfulTransactionResponse['resultXdr'],
    resultMetaXdr:
      undefined as unknown as rpc.Api.GetSuccessfulTransactionResponse['resultMetaXdr'],
    events: { transactionEventsXdr: [], contractEventsXdr: [] },
  };

  if (status === rpc.Api.GetTransactionStatus.SUCCESS) {
    const returnValue = options.returnValue ?? options.retval;
    const success: rpc.Api.GetSuccessfulTransactionResponse = {
      ...common,
      status: rpc.Api.GetTransactionStatus.SUCCESS,
      ...(returnValue !== undefined ? { returnValue } : {}),
    };
    return success;
  }

  const failed: rpc.Api.GetFailedTransactionResponse = {
    ...common,
    status: rpc.Api.GetTransactionStatus.FAILED,
  };
  return failed;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function transactionHash(tx: Transaction | FeeBumpTransaction, fallback: string): string {
  try {
    const maybeHash = (tx as unknown as { hash?: () => Uint8Array }).hash;
    if (typeof maybeHash === 'function') {
      return bytesToHex(maybeHash.call(tx));
    }
  } catch {
    // Fall through to fallback for lightweight transaction mocks.
  }
  return fallback;
}

/**
 * Scriptable Soroban RPC server test double.
 *
 * Overrides `simulateTransaction`, `sendTransaction`, and `getTransaction` on a
 * real `rpc.Server` instance so it can be passed anywhere an `rpc.Server` is
 * accepted while remaining fully in-memory.
 */
export class MockSorobanServer extends rpc.Server {
  private readonly callsList: MockSorobanCall[] = [];
  private readonly initialLatestLedger: number;
  private readonly fixedHash: string | undefined;
  private latestLedger: number;
  private defaultSimulation: MockSorobanSimulationInput = { status: 'success' };
  private queuedSimulations: MockSorobanSimulationInput[] = [];
  private lastQueuedSimulation: MockSorobanSimulationInput | null = null;
  private defaultSend: MockSorobanSendInput | MockSorobanSendHandler = { status: 'PENDING' };
  private queuedSend: MockSorobanSendInput[] = [];
  private lastQueuedSend: MockSorobanSendInput | null = null;
  private defaultPoll: MockSorobanPollInput = { status: 'SUCCESS' };
  private queuedPoll: MockSorobanPollInput[] = [];
  private lastQueuedPoll: MockSorobanPollInput | null = null;

  constructor(options: MockSorobanServerOptions = {}) {
    super(options.url ?? 'https://soroban-testnet.stellar.org');
    this.initialLatestLedger = options.latestLedger ?? 1;
    this.latestLedger = this.initialLatestLedger;
    this.fixedHash = options.transactionHash ?? options.hash;

    const simulationInput = options.simulations ?? options.simulation;
    if (Array.isArray(simulationInput)) {
      this.queuedSimulations = [...simulationInput];
    } else if (simulationInput !== undefined) {
      this.defaultSimulation = simulationInput;
    }

    if (options.sendTransaction !== undefined) {
      if (Array.isArray(options.sendTransaction)) {
        this.queuedSend = [...options.sendTransaction];
      } else {
        this.defaultSend = options.sendTransaction;
      }
    }

    const pollInput =
      options.pollResponses ??
      options.getTransactionResponses ??
      options.pollStatuses?.map((status) => ({ status }));
    if (pollInput !== undefined) {
      this.queuedPoll = [...pollInput];
    }
  }

  /** All recorded calls, in invocation order. */
  get calls(): MockSorobanCall[] {
    return [...this.callsList];
  }

  /** Returns recorded calls, optionally filtered to one method. */
  getCalls(method?: MockSorobanMethod): MockSorobanCall[] {
    return method === undefined
      ? [...this.callsList]
      : this.callsList.filter((call) => call.method === method);
  }

  /** Returns whether a method has been called at least once. */
  wasCalled(method: MockSorobanMethod): boolean {
    return this.callsList.some((call) => call.method === method);
  }

  /** Counts recorded calls, optionally filtered to one method. */
  callCount(method?: MockSorobanMethod): number {
    return this.getCalls(method).length;
  }

  /** Clears recorded call history. */
  resetCalls(): this {
    this.callsList.length = 0;
    return this;
  }

  /** Clears call history, queues, and restores default responses. */
  reset(): this {
    this.resetCalls();
    this.latestLedger = this.initialLatestLedger;
    this.defaultSimulation = { status: 'success' };
    this.queuedSimulations = [];
    this.lastQueuedSimulation = null;
    this.defaultSend = { status: 'PENDING' };
    this.queuedSend = [];
    this.lastQueuedSend = null;
    this.defaultPoll = { status: 'SUCCESS' };
    this.queuedPoll = [];
    this.lastQueuedPoll = null;
    return this;
  }

  /** Sets the default simulation response and clears queued simulations. */
  setSimulation(simulation: MockSorobanSimulationInput): this {
    this.defaultSimulation = simulation;
    this.queuedSimulations = [];
    this.lastQueuedSimulation = null;
    return this;
  }

  /** Queues a simulation response for the next `simulateTransaction` call. */
  queueSimulation(simulation: MockSorobanSimulationInput): this {
    this.queuedSimulations.push(simulation);
    return this;
  }

  /** Queues multiple simulation responses in order. */
  queueSimulations(...simulations: MockSorobanSimulationInput[]): this {
    this.queuedSimulations.push(...simulations);
    return this;
  }

  /** Sets the default `sendTransaction` response, queue, or handler. */
  setSendTransactionResponse(
    response: MockSorobanSendInput | MockSorobanSendInput[] | MockSorobanSendHandler,
  ): this {
    if (Array.isArray(response)) {
      this.queuedSend = [...response];
      this.lastQueuedSend = null;
    } else {
      this.defaultSend = response;
      this.queuedSend = [];
      this.lastQueuedSend = null;
    }
    return this;
  }

  /** Queues a `sendTransaction` response for the next submission. */
  queueSendTransactionResponse(response: MockSorobanSendInput): this {
    this.queuedSend.push(response);
    return this;
  }

  /** Sets the default `getTransaction` poll response and clears queued responses. */
  setTransactionResponse(response: MockSorobanPollInput): this {
    this.defaultPoll = response;
    this.queuedPoll = [];
    this.lastQueuedPoll = null;
    return this;
  }

  /** Alias for {@link setTransactionResponse}. */
  setPollResponse(response: MockSorobanPollInput): this {
    return this.setTransactionResponse(response);
  }

  /** Queues a `getTransaction` response for the next poll. */
  queueTransactionResponse(response: MockSorobanPollInput): this {
    this.queuedPoll.push(response);
    return this;
  }

  /** Queues multiple `getTransaction` responses in order. */
  queueTransactionResponses(...responses: MockSorobanPollInput[]): this {
    this.queuedPoll.push(...responses);
    return this;
  }

  /** Queues `getTransaction` responses from status shorthand values. */
  queuePollStatuses(...statuses: MockSorobanPollStatus[]): this {
    this.queuedPoll.push(...statuses.map((status) => ({ status })));
    return this;
  }

  async simulateTransaction(
    tx: Transaction | FeeBumpTransaction,
  ): Promise<rpc.Api.SimulateTransactionResponse> {
    this.callsList.push({ method: 'simulateTransaction', args: [tx] });
    let input: MockSorobanSimulationInput;
    if (this.queuedSimulations.length > 0) {
      input = this.queuedSimulations.shift() as MockSorobanSimulationInput;
      this.lastQueuedSimulation = input;
    } else {
      input = this.lastQueuedSimulation ?? this.defaultSimulation;
    }
    return normalizeSimulation(input, {
      latestLedger: this.latestLedger,
      hash: this.fixedHash ?? '',
    });
  }

  async sendTransaction(
    tx: Transaction | FeeBumpTransaction,
  ): Promise<rpc.Api.SendTransactionResponse> {
    this.callsList.push({ method: 'sendTransaction', args: [tx] });
    const hash = this.fixedHash ?? transactionHash(tx, 'mock-transaction-hash');
    let input: MockSorobanSendInput;
    if (this.queuedSend.length > 0) {
      input = this.queuedSend.shift() as MockSorobanSendInput;
      this.lastQueuedSend = input;
    } else if (this.lastQueuedSend) {
      input = this.lastQueuedSend;
    } else if (typeof this.defaultSend === 'function') {
      input = await this.defaultSend(tx);
    } else {
      input = this.defaultSend;
    }
    return normalizeSendResponse(input, { latestLedger: this.latestLedger, hash });
  }

  async getTransaction(hash: string): Promise<rpc.Api.GetTransactionResponse> {
    this.callsList.push({ method: 'getTransaction', args: [hash] });
    let input: MockSorobanPollInput;
    if (this.queuedPoll.length > 0) {
      input = this.queuedPoll.shift() as MockSorobanPollInput;
      this.lastQueuedPoll = input;
    } else {
      input = this.lastQueuedPoll ?? this.defaultPoll;
    }
    return normalizePollResponse(input, {
      latestLedger: this.latestLedger,
      hash,
    });
  }
}
