import { Keypair, Transaction, TransactionBuilder } from '@stellar/stellar-sdk';
import { mapStellarError } from '../errors/mapper';
import { NetworkName, getNetwork } from '../network/config';
import type { WalletAdapter } from '../wallets/adapters';

/** Wallet adapter methods tracked by {@link MockWalletAdapter}. */
export type MockWalletMethod =
  'connect' | 'getPublicKey' | 'isConnected' | 'signTransaction' | 'disconnect';

/** Selects one wallet method, or `'all'` for every method. */
export type MockWalletMethodSelector = MockWalletMethod | 'all';

/** A single recorded call made against a {@link MockWalletAdapter}. */
export interface MockWalletCall {
  /** Wallet adapter method that was invoked. */
  method: MockWalletMethod;
  /** Arguments passed to the method. */
  args: unknown[];
  /** Whether the call was rejected by a configured rejection rule. */
  rejected: boolean;
}

/** Declarative rejection rule for {@link MockWalletAdapter}. */
export interface MockWalletRejectionOptions {
  /** Methods that should reject. Defaults to `'signTransaction'`. */
  methods?: MockWalletMethodSelector | MockWalletMethodSelector[];
  /** Error value thrown after mapping through `mapStellarError`. */
  error?: unknown;
  /** Message used when `error` is not provided. */
  message?: string;
  /** Number of matching calls to reject. Defaults to rejecting every matching call. */
  times?: number;
}

/** Per-method latency configuration in milliseconds. */
export type MockWalletLatency = number | Partial<Record<MockWalletMethod, number>>;

/** Configuration accepted by {@link MockWalletAdapter}. */
export interface MockWalletAdapterOptions {
  /** Keypair used to sign transactions. Defaults to a fresh random `Keypair`. */
  keypair?: Keypair;
  /** Initial connection state. Defaults to `true` so signing works out of the box. */
  connected?: boolean;
  /** Simulated latency before every call, or a per-method latency map. */
  latencyMs?: MockWalletLatency;
  /**
   * Rejection configuration or error value. A config object may target specific
   * methods with `methods`; when omitted, `signTransaction` rejects. Passing a
   * plain error/string is shorthand for rejecting `signTransaction` with it.
   */
  rejection?: MockWalletRejectionOptions | Error | string | unknown;
}

const DEFAULT_REJECTION_MESSAGE = 'User rejected the request';
const DEFAULT_REJECTION_METHODS: MockWalletMethodSelector[] = ['signTransaction'];

function isRejectionConfig(value: unknown): value is MockWalletRejectionOptions {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  return 'methods' in value || 'error' in value || 'times' in value;
}

function normalizeLatency(latency: MockWalletLatency | undefined): {
  defaultMs: number;
  perMethod: Partial<Record<MockWalletMethod, number>>;
} {
  if (latency === undefined) {
    return { defaultMs: 0, perMethod: {} };
  }
  if (typeof latency === 'number') {
    assertValidLatency(latency);
    return { defaultMs: latency, perMethod: {} };
  }
  const perMethod: Partial<Record<MockWalletMethod, number>> = {};
  for (const [method, value] of Object.entries(latency)) {
    if (value !== undefined) {
      assertValidLatency(value);
      perMethod[method as MockWalletMethod] = value;
    }
  }
  return { defaultMs: 0, perMethod };
}

function assertValidLatency(value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error('latencyMs must be a non-negative finite number of milliseconds.');
  }
}

function normalizeRejectionMethods(
  selector: MockWalletRejectionOptions['methods'],
): Set<MockWalletMethod> | null {
  const list = Array.isArray(selector) ? selector : [selector ?? DEFAULT_REJECTION_METHODS[0]];
  if (list.includes('all')) {
    return null;
  }
  return new Set(list as MockWalletMethod[]);
}

/**
 * In-memory `WalletAdapter` test double.
 *
 * It maintains connection state, records call history, can simulate latency and
 * rejections, and signs transactions with a real `Keypair` so signatures can be
 * verified end-to-end.
 */
export class MockWalletAdapter implements WalletAdapter {
  /** Keypair used for signing. */
  public readonly keypair: Keypair;

  private readonly callsList: MockWalletCall[] = [];
  private readonly rejectionRules: Array<{
    methods: Set<MockWalletMethod> | null;
    error: unknown;
    remaining: number;
  }> = [];
  private connectedState: boolean;
  private defaultLatencyMs = 0;
  private methodLatencyMs: Partial<Record<MockWalletMethod, number>> = {};

  constructor(options: MockWalletAdapterOptions = {}) {
    this.keypair = options.keypair ?? Keypair.random();
    this.connectedState = options.connected ?? true;
    this.setLatency(options.latencyMs ?? 0);
    if (options.rejection !== undefined && options.rejection !== null) {
      this.addConfiguredRejection(options.rejection);
    }
  }

  /** The public key derived from the configured keypair. */
  get publicKey(): string {
    return this.keypair.publicKey();
  }

  /** Current connection state. */
  get connected(): boolean {
    return this.connectedState;
  }

  /** All recorded calls, in invocation order. */
  get calls(): MockWalletCall[] {
    return [...this.callsList];
  }

  /** Alias for {@link calls}. */
  get history(): MockWalletCall[] {
    return this.calls;
  }

  /** Updates the connection state without recording a wallet call. */
  setConnected(connected: boolean): this {
    this.connectedState = connected;
    return this;
  }

  /** Replaces the latency configuration. */
  setLatency(latencyMs: MockWalletLatency): this {
    const normalized = normalizeLatency(latencyMs);
    this.defaultLatencyMs = normalized.defaultMs;
    this.methodLatencyMs = normalized.perMethod;
    return this;
  }

  /** Queues a one-time rejection for the next matching method call. */
  rejectNext(
    method: MockWalletMethodSelector = 'signTransaction',
    error: unknown = new Error(DEFAULT_REJECTION_MESSAGE),
  ): this {
    this.addRejectionRule(method, error, 1);
    return this;
  }

  /** Permanently rejects matching method calls until cleared. */
  rejectAll(
    method: MockWalletMethodSelector = 'all',
    error: unknown = new Error(DEFAULT_REJECTION_MESSAGE),
  ): this {
    this.addRejectionRule(method, error, Number.POSITIVE_INFINITY);
    return this;
  }

  /** Clears every queued or persistent rejection rule. */
  clearRejections(): this {
    this.rejectionRules.length = 0;
    return this;
  }

  /** Returns recorded calls, optionally filtered to one method. */
  getCalls(method?: MockWalletMethod): MockWalletCall[] {
    return method === undefined
      ? [...this.callsList]
      : this.callsList.filter((call) => call.method === method);
  }

  /** Returns whether a method has been called at least once. */
  wasCalled(method: MockWalletMethod): boolean {
    return this.callsList.some((call) => call.method === method);
  }

  /** Counts recorded calls, optionally filtered to one method. */
  callCount(method?: MockWalletMethod): number {
    return this.getCalls(method).length;
  }

  /** Clears call history without changing connection state or rejection rules. */
  resetCalls(): this {
    this.callsList.length = 0;
    return this;
  }

  /** Clears call history and rejection rules. */
  reset(): this {
    this.resetCalls();
    this.clearRejections();
    return this;
  }

  async connect(): Promise<string> {
    return this.runCall('connect', [], () => {
      this.connectedState = true;
      return this.publicKey;
    });
  }

  async getPublicKey(): Promise<string | null> {
    return this.runCall('getPublicKey', [], () => (this.connectedState ? this.publicKey : null));
  }

  async signTransaction(transaction: Transaction, network: NetworkName): Promise<string> {
    return this.runCall('signTransaction', [transaction, network], () => {
      if (!this.connectedState) {
        throw new Error('Wallet is not connected. Call connect() before signing.');
      }
      const networkConfig = getNetwork(network);
      const signable = TransactionBuilder.fromXDR(
        transaction.toXDR(),
        networkConfig.networkPassphrase,
      );
      if (!(signable instanceof Transaction)) {
        throw new Error('MockWalletAdapter only supports standard Transaction envelopes.');
      }
      signable.sign(this.keypair);
      return signable.toXDR();
    });
  }

  async isConnected(): Promise<boolean> {
    return this.runCall('isConnected', [], () => this.connectedState);
  }

  async disconnect(): Promise<void> {
    await this.runCall('disconnect', [], () => {
      this.connectedState = false;
    });
  }

  private addConfiguredRejection(rejection: unknown): void {
    if (isRejectionConfig(rejection) && !(rejection instanceof Error)) {
      const methods = normalizeRejectionMethods(rejection.methods);
      const error = rejection.error ?? rejection.message ?? new Error(DEFAULT_REJECTION_MESSAGE);
      const times = rejection.times ?? Number.POSITIVE_INFINITY;
      if (typeof times !== 'number' || Number.isNaN(times) || times < 0) {
        throw new Error('rejection.times must be a non-negative number or Infinity.');
      }
      if (times === 0) {
        return;
      }
      this.addRejectionRuleSet(methods, error, times);
      return;
    }
    this.addRejectionRuleSet(
      normalizeRejectionMethods(DEFAULT_REJECTION_METHODS[0]),
      rejection,
      Number.POSITIVE_INFINITY,
    );
  }

  private addRejectionRule(
    method: MockWalletMethodSelector,
    error: unknown,
    remaining: number,
  ): void {
    this.addRejectionRuleSet(normalizeRejectionMethods(method), error, remaining);
  }

  private addRejectionRuleSet(
    methods: Set<MockWalletMethod> | null,
    error: unknown,
    remaining: number,
  ): void {
    this.rejectionRules.push({ methods, error, remaining });
  }

  private consumeRejection(method: MockWalletMethod): { error: unknown } | null {
    const index = this.rejectionRules.findIndex(
      (rule) => rule.methods === null || rule.methods.has(method),
    );
    if (index === -1) {
      return null;
    }
    const rule = this.rejectionRules[index];
    if (!rule) return null;
    rule.remaining -= 1;
    if (rule.remaining <= 0) {
      this.rejectionRules.splice(index, 1);
    }
    return { error: rule.error };
  }

  private async runCall<T>(
    method: MockWalletMethod,
    args: unknown[],
    operation: () => T | Promise<T>,
  ): Promise<T> {
    const record: MockWalletCall = { method, args, rejected: false };
    this.callsList.push(record);

    const delayMs = this.methodLatencyMs[method] ?? this.defaultLatencyMs;
    if (delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }

    const rejection = this.consumeRejection(method);
    if (rejection) {
      record.rejected = true;
      throw mapStellarError(rejection.error);
    }

    try {
      return await operation();
    } catch (error) {
      throw mapStellarError(error);
    }
  }
}
