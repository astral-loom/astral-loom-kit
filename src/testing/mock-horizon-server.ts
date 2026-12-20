import { FeeBumpTransaction, Horizon, Transaction } from '@stellar/stellar-sdk';

/** Horizon server methods tracked by {@link MockHorizonServer}. */
export type MockHorizonMethod = 'loadAccount' | 'feeStats' | 'operations' | 'submitTransaction';

/** A single recorded call made against a {@link MockHorizonServer}. */
export interface MockHorizonCall {
  method: MockHorizonMethod;
  args: unknown[];
}

/** Flexible balance input accepted by {@link MockHorizonServer}. */
export interface MockHorizonBalanceInput {
  balance: string;
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
  limit?: string;
  buying_liabilities?: string;
  selling_liabilities?: string;
  liquidity_pool_id?: string;
  last_modified_ledger?: number;
  is_authorized?: boolean;
  is_authorized_to_maintain_liabilities?: boolean;
  is_clawback_enabled?: boolean;
  sponsor?: string;
  [key: string]: unknown;
}

/** Account configuration accepted by {@link MockHorizonServer}. */
export interface MockHorizonAccountConfig {
  sequence?: string;
  subentry_count?: number;
  home_domain?: string;
  inflation_destination?: string;
  last_modified_ledger?: number;
  last_modified_time?: string;
  thresholds?: Partial<Horizon.HorizonApi.AccountThresholds>;
  flags?: Partial<Horizon.HorizonApi.Flags>;
  balances?: MockHorizonBalanceInput[];
  signers?: Horizon.ServerApi.AccountRecordSigners[];
  data?: Record<string, string>;
  data_attr?: Record<string, string>;
  sponsor?: string;
  num_sponsoring?: number;
  num_sponsored?: number;
}

/** Flexible operation record input accepted by {@link MockHorizonServer}. */
export type MockHorizonOperationInput = Record<string, unknown>;

/** Partial fee stats merged over the mock defaults. */
export interface MockHorizonFeeStatsInput extends Partial<
  Omit<Horizon.HorizonApi.FeeStatsResponse, 'fee_charged' | 'max_fee'>
> {
  fee_charged?: Partial<Horizon.HorizonApi.FeeDistribution>;
  max_fee?: Partial<Horizon.HorizonApi.FeeDistribution>;
}

/** Partial submit response merged over the mock defaults. */
export type MockHorizonSubmitResponse = Partial<Horizon.HorizonApi.SubmitTransactionResponse>;

export type MockHorizonSubmitHandler = (
  transaction: Transaction | FeeBumpTransaction,
  options?: Parameters<Horizon.Server['submitTransaction']>[1],
) => MockHorizonSubmitResponse | Promise<MockHorizonSubmitResponse>;

/** Configuration accepted by {@link MockHorizonServer}. */
export interface MockHorizonServerOptions {
  /** Horizon URL assigned to the underlying `Horizon.Server`. Defaults to testnet. */
  url?: string;
  /** Accounts keyed by public key. Unknown accounts receive default values. */
  accounts?: Record<string, MockHorizonAccountConfig>;
  /** Default balances used for accounts that do not specify their own. */
  balances?: MockHorizonBalanceInput[];
  /** Defaults merged into every account response. */
  defaultAccount?: MockHorizonAccountConfig;
  /** Errors thrown by `loadAccount`, keyed by account ID (`'*'` is a fallback). */
  accountErrors?: Record<string, unknown>;
  /** Global error thrown by every `loadAccount` call. */
  loadAccountError?: unknown;
  /** Partial fee stats merged over Horizon-like defaults. */
  feeStats?: MockHorizonFeeStatsInput;
  /** Error thrown by `feeStats`. */
  feeStatsError?: unknown;
  /** Operations returned by `operations()` when no account-specific list is set. */
  operations?: MockHorizonOperationInput[];
  /** Operations keyed by account ID for `.forAccount()` queries. */
  operationsByAccount?: Record<string, MockHorizonOperationInput[]>;
  /** Error thrown when an operations call is executed. */
  operationsError?: unknown;
  /** Default submit response, an ordered response array, or a handler. */
  submitTransaction?:
    MockHorizonSubmitResponse | MockHorizonSubmitResponse[] | MockHorizonSubmitHandler;
  /** Error thrown by `submitTransaction`. */
  submitError?: unknown;
  /** Ledger number used in default responses. Defaults to `1`. */
  ledger?: number;
}

interface MockOperationFilters {
  accountId?: string;
  ledger?: number | string;
  transactionId?: string;
  limit?: number;
  order: 'asc' | 'desc';
  cursor?: string;
  includeFailed: boolean;
}

type MockOperationResolver = (
  filters: MockOperationFilters,
) => Horizon.ServerApi.CollectionPage<Horizon.ServerApi.OperationRecord>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function createCollectionPage<T extends Horizon.HorizonApi.BaseResponse>(
  records: T[],
): Horizon.ServerApi.CollectionPage<T> {
  const page: Horizon.ServerApi.CollectionPage<T> = {
    records,
    next: async () => createCollectionPage<T>([]),
    prev: async () => createCollectionPage<T>([]),
  };
  return page;
}

function normalizeBalance(input: MockHorizonBalanceInput): Horizon.HorizonApi.BalanceLine {
  const assetType = input.asset_type ?? 'native';
  const base: Record<string, unknown> = {
    asset_type: assetType,
    buying_liabilities: input.buying_liabilities ?? '0.0000000',
    selling_liabilities: input.selling_liabilities ?? '0.0000000',
    ...(assetType === 'native'
      ? {}
      : {
          limit: input.limit ?? '922337203685.4775807',
          last_modified_ledger: input.last_modified_ledger ?? 1,
        }),
    ...(assetType === 'native' || assetType === 'liquidity_pool_shares'
      ? {}
      : {
          is_authorized: input.is_authorized ?? true,
          is_authorized_to_maintain_liabilities:
            input.is_authorized_to_maintain_liabilities ?? true,
          is_clawback_enabled: input.is_clawback_enabled ?? false,
          ...(input.asset_code ? { asset_code: input.asset_code } : {}),
          ...(input.asset_issuer ? { asset_issuer: input.asset_issuer } : {}),
        }),
    ...(assetType === 'liquidity_pool_shares' && input.liquidity_pool_id
      ? { liquidity_pool_id: input.liquidity_pool_id }
      : {}),
    ...(input.sponsor ? { sponsor: input.sponsor } : {}),
    ...input,
    balance: input.balance,
  };
  return base as unknown as Horizon.HorizonApi.BalanceLine;
}

function createDefaultBalance(): MockHorizonBalanceInput {
  return { balance: '10000.0000000', asset_type: 'native' };
}

function normalizeOperation(
  input: MockHorizonOperationInput,
  index: number,
): Horizon.ServerApi.OperationRecord {
  const id = typeof input.id === 'string' && input.id ? input.id : `mock-operation-${index + 1}`;
  const links = {
    self: { href: '' },
    succeeds: { href: '' },
    precedes: { href: '' },
    effects: { href: '' },
    transaction: { href: '' },
    ...(isRecord(input._links) ? input._links : {}),
  };
  const defaults = {
    _links: links,
    id,
    paging_token: typeof input.paging_token === 'string' ? input.paging_token : id,
    source_account: typeof input.source_account === 'string' ? input.source_account : '',
    type: typeof input.type === 'string' ? input.type : 'payment',
    type_i: typeof input.type_i === 'number' ? input.type_i : 1,
    created_at: typeof input.created_at === 'string' ? input.created_at : new Date(0).toISOString(),
    transaction_hash: typeof input.transaction_hash === 'string' ? input.transaction_hash : '',
    transaction_successful:
      typeof input.transaction_successful === 'boolean' ? input.transaction_successful : true,
  };
  const record = { ...defaults, ...input } as unknown as Horizon.ServerApi.OperationRecord;
  record.self = async () => record;
  record.succeeds = async () => record;
  record.precedes = async () => record;
  record.effects = async () => createCollectionPage([]);
  record.transaction = async () => ({}) as Horizon.ServerApi.TransactionRecord;
  return record;
}

function createFeeDistribution(value: string): Horizon.HorizonApi.FeeDistribution {
  return {
    max: value,
    min: value,
    mode: value,
    p10: value,
    p20: value,
    p30: value,
    p40: value,
    p50: value,
    p60: value,
    p70: value,
    p80: value,
    p90: value,
    p95: value,
    p99: value,
  };
}

function mergeFeeStatsInput(
  base: MockHorizonFeeStatsInput,
  overrides: MockHorizonFeeStatsInput,
): MockHorizonFeeStatsInput {
  return {
    ...base,
    ...overrides,
    fee_charged: {
      ...(base.fee_charged ?? {}),
      ...(overrides.fee_charged ?? {}),
    },
    max_fee: {
      ...(base.max_fee ?? {}),
      ...(overrides.max_fee ?? {}),
    },
  };
}

function createDefaultFeeStats(
  ledger: number,
  overrides: MockHorizonFeeStatsInput = {},
): Horizon.HorizonApi.FeeStatsResponse {
  const base: Horizon.HorizonApi.FeeStatsResponse = {
    last_ledger: String(ledger),
    last_ledger_base_fee: '100',
    ledger_capacity_usage: '0.5',
    fee_charged: createFeeDistribution('100'),
    max_fee: createFeeDistribution('1000'),
  };
  const { fee_charged: feeChargedOverride, max_fee: maxFeeOverride, ...rest } = overrides;
  return {
    ...base,
    ...rest,
    fee_charged: {
      ...base.fee_charged,
      ...(feeChargedOverride ?? {}),
    },
    max_fee: {
      ...base.max_fee,
      ...(maxFeeOverride ?? {}),
    },
  };
}

class MockOperationCallBuilder {
  private readonly filters: MockOperationFilters = {
    order: 'asc',
    includeFailed: false,
  };

  constructor(private readonly resolver: MockOperationResolver) {}

  forAccount(accountId: string): this {
    this.filters.accountId = accountId;
    return this;
  }

  forLedger(sequence: number | string): this {
    this.filters.ledger = sequence;
    return this;
  }

  forTransaction(transactionId: string): this {
    this.filters.transactionId = transactionId;
    return this;
  }

  forClaimableBalance(_claimableBalanceId: string): this {
    return this;
  }

  forLiquidityPool(_poolId: string): this {
    return this;
  }

  includeFailed(value: boolean): this {
    this.filters.includeFailed = value;
    return this;
  }

  limit(recordsNumber: number): this {
    this.filters.limit = recordsNumber;
    return this;
  }

  order(direction: 'asc' | 'desc'): this {
    this.filters.order = direction;
    return this;
  }

  cursor(cursor: string): this {
    this.filters.cursor = cursor;
    return this;
  }

  join(_include: 'transactions'): this {
    return this;
  }

  call(): Promise<Horizon.ServerApi.CollectionPage<Horizon.ServerApi.OperationRecord>> {
    return Promise.resolve().then(() => this.resolver({ ...this.filters }));
  }

  then<
    TResult1 = Horizon.ServerApi.CollectionPage<Horizon.ServerApi.OperationRecord>,
    TResult2 = never,
  >(
    onfulfilled?:
      | ((
          value: Horizon.ServerApi.CollectionPage<Horizon.ServerApi.OperationRecord>,
        ) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.call().then(onfulfilled, onrejected);
  }

  stream(): () => void {
    return () => undefined;
  }
}

/**
 * In-memory Horizon server test double.
 *
 * Overrides `loadAccount`, `feeStats`, `operations`, and `submitTransaction` on
 * a real `Horizon.Server` instance so it can be passed directly to code that
 * expects a Horizon server while never touching the network.
 */
export class MockHorizonServer extends Horizon.Server {
  private readonly callsList: MockHorizonCall[] = [];
  private readonly accountConfigs = new Map<string, MockHorizonAccountConfig>();
  private readonly accountErrors = new Map<string, unknown>();
  private readonly ledger: number;
  private readonly defaultBalances: MockHorizonBalanceInput[];
  private defaultAccount: MockHorizonAccountConfig;
  private loadAccountError: unknown;
  private feeStatsOverrides: MockHorizonFeeStatsInput;
  private feeStatsError: unknown;
  private operationsRecords: Horizon.ServerApi.OperationRecord[] = [];
  private operationsByAccount = new Map<string, Horizon.ServerApi.OperationRecord[]>();
  private operationsError: unknown;
  private defaultSubmit: MockHorizonSubmitResponse | MockHorizonSubmitHandler = {};
  private queuedSubmit: MockHorizonSubmitResponse[] = [];
  private lastQueuedSubmit: MockHorizonSubmitResponse | null = null;
  private submitError: unknown;

  constructor(options: MockHorizonServerOptions = {}) {
    super(options.url ?? 'https://horizon-testnet.stellar.org');
    this.ledger = options.ledger ?? 1;
    this.defaultBalances = (options.balances ?? [createDefaultBalance()]).map((balance) => ({
      ...balance,
    }));
    this.defaultAccount = { ...(options.defaultAccount ?? {}) };
    for (const [accountId, config] of Object.entries(options.accounts ?? {})) {
      this.accountConfigs.set(accountId, { ...config });
    }
    for (const [accountId, error] of Object.entries(options.accountErrors ?? {})) {
      if (error != null) {
        this.accountErrors.set(accountId, error);
      }
    }
    this.loadAccountError = options.loadAccountError;
    this.feeStatsOverrides = { ...(options.feeStats ?? {}) };
    this.feeStatsError = options.feeStatsError;
    this.operationsRecords = (options.operations ?? []).map(normalizeOperation);
    for (const [accountId, records] of Object.entries(options.operationsByAccount ?? {})) {
      this.operationsByAccount.set(accountId, records.map(normalizeOperation));
    }
    this.operationsError = options.operationsError;
    if (options.submitTransaction !== undefined) {
      if (Array.isArray(options.submitTransaction)) {
        this.queuedSubmit = [...options.submitTransaction];
      } else {
        this.defaultSubmit = options.submitTransaction;
      }
    }
    this.submitError = options.submitError;
  }

  /** All recorded calls, in invocation order. */
  get calls(): MockHorizonCall[] {
    return [...this.callsList];
  }

  /** Returns recorded calls, optionally filtered to one method. */
  getCalls(method?: MockHorizonMethod): MockHorizonCall[] {
    return method === undefined
      ? [...this.callsList]
      : this.callsList.filter((call) => call.method === method);
  }

  /** Returns whether a method has been called at least once. */
  wasCalled(method: MockHorizonMethod): boolean {
    return this.callsList.some((call) => call.method === method);
  }

  /** Counts recorded calls, optionally filtered to one method. */
  callCount(method?: MockHorizonMethod): number {
    return this.getCalls(method).length;
  }

  /** Clears recorded call history. */
  resetCalls(): this {
    this.callsList.length = 0;
    return this;
  }

  /** Configures or replaces an account response. */
  setAccount(accountId: string, config: MockHorizonAccountConfig): this {
    this.accountConfigs.set(accountId, { ...config });
    return this;
  }

  /** Updates the balances returned for an account. */
  setBalances(accountId: string, balances: MockHorizonBalanceInput[]): this {
    const existing = this.accountConfigs.get(accountId) ?? {};
    this.accountConfigs.set(accountId, {
      ...existing,
      balances: balances.map((b) => ({ ...b })),
    });
    return this;
  }

  /** Configures an error thrown by `loadAccount` for a specific account ID. */
  setAccountError(accountId: string, error: unknown): this {
    if (error === undefined || error === null) {
      this.accountErrors.delete(accountId);
    } else {
      this.accountErrors.set(accountId, error);
    }
    return this;
  }

  /** Sets a global error thrown by `loadAccount`; pass `null` to clear it. */
  setLoadAccountError(error: unknown): this {
    this.loadAccountError = error ?? undefined;
    return this;
  }

  /** Updates `feeStats` overrides. */
  setFeeStats(overrides: MockHorizonFeeStatsInput): this {
    this.feeStatsOverrides = mergeFeeStatsInput(this.feeStatsOverrides, overrides);
    return this;
  }

  /** Configures an error thrown by `feeStats`; pass `null` to clear it. */
  setFeeStatsError(error: unknown): this {
    this.feeStatsError = error ?? undefined;
    return this;
  }

  /** Replaces the operations returned for all accounts. */
  setOperations(operations: MockHorizonOperationInput[], accountId?: string): this {
    const normalized = operations.map(normalizeOperation);
    if (accountId === undefined) {
      this.operationsRecords = normalized;
    } else {
      this.operationsByAccount.set(accountId, normalized);
    }
    return this;
  }

  /** Configures an error thrown when an operations query executes; pass `null` to clear it. */
  setOperationsError(error: unknown): this {
    this.operationsError = error ?? undefined;
    return this;
  }

  /** Configures the default `submitTransaction` response, handler, or response queue. */
  setSubmitResponse(
    response: MockHorizonSubmitResponse | MockHorizonSubmitResponse[] | MockHorizonSubmitHandler,
  ): this {
    if (Array.isArray(response)) {
      this.queuedSubmit = [...response];
      this.lastQueuedSubmit = null;
    } else {
      this.defaultSubmit = response;
      this.queuedSubmit = [];
      this.lastQueuedSubmit = null;
    }
    return this;
  }

  /** Queues a `submitTransaction` response for the next call. */
  queueSubmitResponse(response: MockHorizonSubmitResponse): this {
    this.queuedSubmit.push(response);
    return this;
  }

  /** Configures an error thrown by `submitTransaction`; pass `null` to clear it. */
  setSubmitError(error: unknown): this {
    this.submitError = error ?? undefined;
    return this;
  }

  private findAccountError(accountId: string): unknown {
    if (this.accountErrors.has(accountId)) {
      return this.accountErrors.get(accountId);
    }
    if (this.accountErrors.has('*')) {
      return this.accountErrors.get('*');
    }
    return this.loadAccountError ?? undefined;
  }

  private buildAccountRecord(accountId: string): Horizon.ServerApi.AccountRecord {
    const configured = this.accountConfigs.get(accountId) ?? {};
    const config: MockHorizonAccountConfig = {
      ...this.defaultAccount,
      ...configured,
      thresholds: {
        ...(this.defaultAccount.thresholds ?? {}),
        ...(configured.thresholds ?? {}),
      },
      flags: {
        ...(this.defaultAccount.flags ?? {}),
        ...(configured.flags ?? {}),
      },
    };
    const balances = (config.balances ?? this.defaultBalances).map(normalizeBalance);
    const data = config.data_attr ?? config.data ?? {};
    const record = {
      _links: {
        self: { href: `${this.serverURL.toString().replace(/\/$/, '')}/accounts/${accountId}` },
        transactions: { href: '' },
        operations: { href: '' },
        payments: { href: '' },
        effects: { href: '' },
        offers: { href: '' },
        trades: { href: '' },
        data: { href: '' },
      },
      id: accountId,
      paging_token: accountId,
      account_id: accountId,
      sequence: config.sequence ?? '1',
      subentry_count: config.subentry_count ?? 0,
      ...(config.home_domain ? { home_domain: config.home_domain } : {}),
      ...(config.inflation_destination
        ? { inflation_destination: config.inflation_destination }
        : {}),
      last_modified_ledger: config.last_modified_ledger ?? this.ledger,
      last_modified_time: config.last_modified_time ?? new Date(0).toISOString(),
      thresholds: {
        low_threshold: 0,
        med_threshold: 0,
        high_threshold: 0,
        ...(config.thresholds ?? {}),
      },
      flags: {
        auth_immutable: false,
        auth_required: false,
        auth_revocable: false,
        auth_clawback_enabled: false,
        ...(config.flags ?? {}),
      },
      balances,
      signers: config.signers ?? [{ key: accountId, weight: 1, type: 'ed25519_public_key' }],
      data: async ({ value }: { value: string }) => ({ value: data[value] ?? '' }),
      data_attr: data,
      ...(config.sponsor ? { sponsor: config.sponsor } : {}),
      num_sponsoring: config.num_sponsoring ?? 0,
      num_sponsored: config.num_sponsored ?? 0,
      transactions: async () => createCollectionPage([]),
      effects: async () => createCollectionPage([]),
      offers: async () => createCollectionPage([]),
      operations: async () => createCollectionPage([]),
      payments: async () => createCollectionPage([]),
      trades: async () => createCollectionPage([]),
    };
    return record as unknown as Horizon.ServerApi.AccountRecord;
  }

  private resolveOperations(
    filters: MockOperationFilters,
  ): Horizon.ServerApi.CollectionPage<Horizon.ServerApi.OperationRecord> {
    if (this.operationsError != null) {
      throw this.operationsError;
    }

    let records: Horizon.ServerApi.OperationRecord[];
    if (filters.accountId !== undefined) {
      const byAccount = this.operationsByAccount.get(filters.accountId);
      if (byAccount) {
        records = byAccount;
      } else {
        records = this.operationsRecords.filter((record) => {
          const raw = record as unknown as Record<string, unknown>;
          return (
            record.source_account === filters.accountId ||
            raw.from === filters.accountId ||
            raw.to === filters.accountId
          );
        });
      }
    } else {
      records = this.operationsRecords;
    }

    if (filters.transactionId !== undefined) {
      records = records.filter((record) => record.transaction_hash === filters.transactionId);
    }
    if (filters.ledger !== undefined) {
      const ledgerNumber = Number(filters.ledger);
      records = records.filter((record) => {
        const raw = record as unknown as Record<string, unknown>;
        return raw.ledger === undefined || Number(raw.ledger) === ledgerNumber;
      });
    }
    if (!filters.includeFailed) {
      records = records.filter((record) => record.transaction_successful !== false);
    }

    const sorted = [...records];
    if (filters.order === 'desc') {
      sorted.reverse();
    }
    const limited =
      filters.limit === undefined ? sorted : sorted.slice(0, Math.max(0, filters.limit));
    return createCollectionPage(limited);
  }

  async loadAccount(accountId: string): Promise<Horizon.AccountResponse> {
    this.callsList.push({ method: 'loadAccount', args: [accountId] });
    const error = this.findAccountError(accountId);
    if (error != null) {
      throw error;
    }
    return new Horizon.AccountResponse(this.buildAccountRecord(accountId));
  }

  async feeStats(): Promise<Horizon.HorizonApi.FeeStatsResponse> {
    this.callsList.push({ method: 'feeStats', args: [] });
    if (this.feeStatsError != null) {
      throw this.feeStatsError;
    }
    return createDefaultFeeStats(this.ledger, this.feeStatsOverrides);
  }

  operations(): ReturnType<Horizon.Server['operations']> {
    this.callsList.push({ method: 'operations', args: [] });
    const builder = new MockOperationCallBuilder((filters) => this.resolveOperations(filters));
    return builder as unknown as ReturnType<Horizon.Server['operations']>;
  }

  async submitTransaction(
    transaction: Transaction | FeeBumpTransaction,
    opts?: Parameters<Horizon.Server['submitTransaction']>[1],
  ): Promise<Horizon.HorizonApi.SubmitTransactionResponse> {
    this.callsList.push({
      method: 'submitTransaction',
      args: opts === undefined ? [transaction] : [transaction, opts],
    });
    if (this.submitError != null) {
      throw this.submitError;
    }

    let input: MockHorizonSubmitResponse;
    if (this.queuedSubmit.length > 0) {
      input = this.queuedSubmit.shift() as MockHorizonSubmitResponse;
      this.lastQueuedSubmit = input;
    } else if (this.lastQueuedSubmit) {
      input = this.lastQueuedSubmit;
    } else if (typeof this.defaultSubmit === 'function') {
      input = await this.defaultSubmit(transaction, opts);
    } else {
      input = this.defaultSubmit;
    }

    let fallbackHash = 'mock-transaction-hash';
    try {
      const maybeHash = (transaction as unknown as { hash?: () => Uint8Array }).hash;
      if (typeof maybeHash === 'function') {
        fallbackHash = Array.from(maybeHash.call(transaction), (byte) =>
          byte.toString(16).padStart(2, '0'),
        ).join('');
      }
    } catch {
      // Fall through to the fixed fallback hash for lightweight transaction mocks.
    }
    const envelopeXdr =
      typeof (transaction as unknown as { toXDR?: () => string }).toXDR === 'function'
        ? transaction.toXDR()
        : '';
    const hash = input.hash ?? fallbackHash;
    return {
      hash,
      ledger: input.ledger ?? this.ledger,
      successful: input.successful ?? true,
      envelope_xdr: input.envelope_xdr ?? envelopeXdr,
      result_xdr: input.result_xdr ?? '',
      result_meta_xdr: input.result_meta_xdr ?? '',
      paging_token: input.paging_token ?? hash,
    };
  }
}
