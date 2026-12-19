import { StellarErrorCode, StellarKitError } from '../errors';
import { createManagedAbortContext } from '../network/abort';
import { assertValidAssetCode, assertValidPositiveAmount } from '../utils/validators';
import {
  anchorRequest,
  AnchorEndpoint,
  assertJwt,
  assertNonEmptyString,
  discoverAnchorEndpoint,
  type AnchorClientInit,
  type AnchorClientOptions,
} from './anchor-http';

export interface Sep6FieldInfo {
  description?: string;
  optional?: boolean;
  choices?: string[];
  [key: string]: unknown;
}

export interface Sep6AssetInfo {
  enabled: boolean;
  min_amount?: number;
  max_amount?: number;
  fee_fixed?: number;
  fee_percent?: number;
  fields?: Record<string, Sep6FieldInfo>;
  [key: string]: unknown;
}

export interface Sep6InfoResponse {
  deposit?: Record<string, Sep6AssetInfo>;
  withdraw?: Record<string, Sep6AssetInfo>;
  fee?: { enabled: boolean; [key: string]: unknown };
  [key: string]: unknown;
}

export interface Sep6FeeParams {
  operation: 'deposit' | 'withdraw';
  assetCode: string;
  amount?: string | number;
  type?: string;
  jwt?: string;
}

export interface Sep6FeeResponse {
  fee: string;
  [key: string]: unknown;
}

export interface Sep6DepositParams {
  assetCode: string;
  assetIssuer?: string;
  account?: string;
  amount?: string | number;
  memo?: string;
  memoType?: string;
  emailAddress?: string;
  customerId?: string;
  lang?: string;
  claimableBalanceSupported?: boolean;
  fundingMethod?: string;
  quoteId?: string;
  fields?: Record<string, string | number | boolean | undefined>;
  jwt?: string;
}

export interface Sep6WithdrawParams {
  assetCode: string;
  assetIssuer?: string;
  account?: string;
  amount?: string | number;
  type?: string;
  dest?: string;
  destExtra?: string;
  memo?: string;
  memoType?: string;
  customerId?: string;
  lang?: string;
  fundingMethod?: string;
  locationId?: string;
  refundMemo?: string;
  refundMemoType?: string;
  fields?: Record<string, string | number | boolean | undefined>;
  jwt?: string;
}

export interface Sep6DepositResponse {
  how: string;
  id?: string;
  eta?: number;
  min_amount?: number;
  max_amount?: number;
  fee_fixed?: number;
  fee_percent?: number;
  extra_info?: Record<string, unknown>;
  instructions?: string[];
  [key: string]: unknown;
}

export interface Sep6WithdrawResponse {
  account_id?: string;
  memo_type?: string;
  memo?: string;
  id?: string;
  eta?: number;
  min_amount?: number;
  max_amount?: number;
  fee_fixed?: number;
  fee_percent?: number;
  extra_info?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface Sep6Transaction {
  id: string;
  kind?: 'deposit' | 'withdrawal' | string;
  status: string;
  status_eta?: number;
  more_info_url?: string;
  amount_in?: string;
  amount_out?: string;
  amount_fee?: string;
  message?: string;
  started_at?: string;
  updated_at?: string;
  completed_at?: string;
  [key: string]: unknown;
}

export interface Sep6TransactionsParams {
  assetCode?: string;
  account?: string;
  noOlderThan?: string;
  limit?: number;
  kind?: 'deposit' | 'withdrawal';
  pagingId?: string;
  lang?: string;
  jwt?: string;
}

export interface Sep6PollOptions {
  pollIntervalMs?: number;
  maxAttempts?: number;
  onStatusChange?: (transaction: Sep6Transaction, previousStatus?: string) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
  jwt?: string;
}

const SEP6_TERMINAL_STATUSES = new Set(['completed', 'error', 'refunded', 'expired']);

function addOptionalFields(
  query: Record<string, string | number | boolean | undefined>,
  fields: Record<string, string | number | boolean | undefined> | undefined,
): void {
  if (fields === undefined) return;
  if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'fields must be a plain object.');
  }
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) {
      query[assertNonEmptyString(key, 'fields key')] = value;
    }
  }
}

function addOptionalAmount(
  query: Record<string, string | number | boolean | undefined>,
  amount: string | number | undefined,
): void {
  if (amount !== undefined) {
    query.amount = assertValidPositiveAmount(amount, 'amount');
  }
}

function validatePollOptions(pollIntervalMs: number, maxAttempts: number): void {
  if (!Number.isFinite(pollIntervalMs) || pollIntervalMs < 0) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'pollIntervalMs must be a non-negative finite number.',
    );
  }
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'maxAttempts must be a positive integer.',
    );
  }
}

/**
 * Client for SEP-0006 programmatic deposit and withdrawal flows.
 * Discovers TRANSFER_SERVER from stellar.toml or accepts an HTTPS base URL.
 */
export class Sep6Client {
  private readonly endpoint: AnchorEndpoint;
  private readonly fetchImpl: typeof fetch | undefined;

  constructor(config: AnchorClientInit) {
    this.endpoint = new AnchorEndpoint(config, ['TRANSFER_SERVER'], 'SEP-6 client');
    this.fetchImpl = typeof config === 'object' && config !== null ? config.fetch : undefined;
  }

  static async fromDomain(
    domain: string,
    options?: Omit<AnchorClientOptions, 'baseUrl' | 'domain'>,
  ): Promise<Sep6Client> {
    const baseUrl = await discoverAnchorEndpoint(
      domain,
      ['TRANSFER_SERVER'],
      'SEP-6 client',
      options?.fetch,
    );
    return new Sep6Client({ baseUrl, ...(options?.fetch ? { fetch: options.fetch } : {}) });
  }

  async getInfo(jwt?: string): Promise<Sep6InfoResponse> {
    const token = assertJwt(jwt, false);
    const baseUrl = await this.endpoint.resolve();
    return anchorRequest<Sep6InfoResponse>(baseUrl, {
      method: 'GET',
      path: '/info',
      jwt: token,
      fetchImpl: this.fetchImpl,
    });
  }

  async getFee(params: Sep6FeeParams, jwt?: string): Promise<Sep6FeeResponse> {
    const token = assertJwt(jwt ?? params.jwt, false);
    const operation = params.operation;
    if (operation !== 'deposit' && operation !== 'withdraw') {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'operation must be either "deposit" or "withdraw".',
      );
    }
    const query: Record<string, string | number | boolean | undefined> = {
      operation,
      asset_code: assertValidAssetCode(params.assetCode, 'assetCode'),
    };
    addOptionalAmount(query, params.amount);
    if (params.type !== undefined) {
      query.type = assertNonEmptyString(params.type, 'type');
    }
    const baseUrl = await this.endpoint.resolve();
    return anchorRequest<Sep6FeeResponse>(baseUrl, {
      method: 'GET',
      path: '/fee',
      query,
      jwt: token,
      fetchImpl: this.fetchImpl,
    });
  }

  async deposit(params: Sep6DepositParams, jwt?: string): Promise<Sep6DepositResponse> {
    const token = assertJwt(jwt ?? params.jwt, false);
    const query: Record<string, string | number | boolean | undefined> = {
      asset_code: assertValidAssetCode(params.assetCode, 'assetCode'),
    };
    if (params.assetIssuer !== undefined) {
      query.asset_issuer = assertNonEmptyString(params.assetIssuer, 'assetIssuer');
    }
    if (params.account !== undefined) {
      query.account = assertNonEmptyString(params.account, 'account');
    }
    addOptionalAmount(query, params.amount);
    if (params.memo !== undefined) query.memo = params.memo;
    if (params.memoType !== undefined) {
      query.memo_type = assertNonEmptyString(params.memoType, 'memoType');
    }
    if (params.emailAddress !== undefined) {
      query.email_address = assertNonEmptyString(params.emailAddress, 'emailAddress');
    }
    if (params.customerId !== undefined) {
      query.customer_id = assertNonEmptyString(params.customerId, 'customerId');
    }
    if (params.lang !== undefined) query.lang = assertNonEmptyString(params.lang, 'lang');
    if (params.claimableBalanceSupported !== undefined) {
      query.claimable_balance_supported = params.claimableBalanceSupported;
    }
    if (params.fundingMethod !== undefined) {
      query.funding_method = assertNonEmptyString(params.fundingMethod, 'fundingMethod');
    }
    if (params.quoteId !== undefined) {
      query.quote_id = assertNonEmptyString(params.quoteId, 'quoteId');
    }
    addOptionalFields(query, params.fields);
    const baseUrl = await this.endpoint.resolve();
    return anchorRequest<Sep6DepositResponse>(baseUrl, {
      method: 'GET',
      path: '/deposit',
      query,
      jwt: token,
      fetchImpl: this.fetchImpl,
    });
  }

  async withdraw(params: Sep6WithdrawParams, jwt?: string): Promise<Sep6WithdrawResponse> {
    const token = assertJwt(jwt ?? params.jwt, false);
    const query: Record<string, string | number | boolean | undefined> = {
      asset_code: assertValidAssetCode(params.assetCode, 'assetCode'),
    };
    if (params.assetIssuer !== undefined) {
      query.asset_issuer = assertNonEmptyString(params.assetIssuer, 'assetIssuer');
    }
    if (params.account !== undefined) {
      query.account = assertNonEmptyString(params.account, 'account');
    }
    addOptionalAmount(query, params.amount);
    if (params.type !== undefined) query.type = assertNonEmptyString(params.type, 'type');
    if (params.dest !== undefined) query.dest = assertNonEmptyString(params.dest, 'dest');
    if (params.destExtra !== undefined) {
      query.dest_extra = assertNonEmptyString(params.destExtra, 'destExtra');
    }
    if (params.memo !== undefined) query.memo = params.memo;
    if (params.memoType !== undefined) {
      query.memo_type = assertNonEmptyString(params.memoType, 'memoType');
    }
    if (params.customerId !== undefined) {
      query.customer_id = assertNonEmptyString(params.customerId, 'customerId');
    }
    if (params.lang !== undefined) query.lang = assertNonEmptyString(params.lang, 'lang');
    if (params.fundingMethod !== undefined) {
      query.funding_method = assertNonEmptyString(params.fundingMethod, 'fundingMethod');
    }
    if (params.locationId !== undefined) {
      query.location_id = assertNonEmptyString(params.locationId, 'locationId');
    }
    if (params.refundMemo !== undefined) query.refund_memo = params.refundMemo;
    if (params.refundMemoType !== undefined) {
      query.refund_memo_type = assertNonEmptyString(params.refundMemoType, 'refundMemoType');
    }
    addOptionalFields(query, params.fields);
    const baseUrl = await this.endpoint.resolve();
    return anchorRequest<Sep6WithdrawResponse>(baseUrl, {
      method: 'GET',
      path: '/withdraw',
      query,
      jwt: token,
      fetchImpl: this.fetchImpl,
    });
  }

  async getTransaction(id: string, jwt?: string): Promise<Sep6Transaction> {
    const transactionId = assertNonEmptyString(id, 'id');
    const token = assertJwt(jwt, false);
    const baseUrl = await this.endpoint.resolve();
    const response = await anchorRequest<{ transaction: Sep6Transaction }>(baseUrl, {
      method: 'GET',
      path: '/transaction',
      query: { id: transactionId },
      jwt: token,
      fetchImpl: this.fetchImpl,
    });
    return response.transaction;
  }

  async getTransactions(
    params: Sep6TransactionsParams = {},
    jwt?: string,
  ): Promise<Sep6Transaction[]> {
    const token = assertJwt(jwt ?? params.jwt, false);
    const query: Record<string, string | number | boolean | undefined> = {};
    if (params.assetCode !== undefined) {
      query.asset_code = assertValidAssetCode(params.assetCode, 'assetCode');
    }
    if (params.account !== undefined) {
      query.account = assertNonEmptyString(params.account, 'account');
    }
    if (params.noOlderThan !== undefined) {
      query.no_older_than = assertNonEmptyString(params.noOlderThan, 'noOlderThan');
    }
    if (params.limit !== undefined) {
      if (!Number.isInteger(params.limit) || params.limit < 1) {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'limit must be a positive integer.',
        );
      }
      query.limit = params.limit;
    }
    if (params.kind !== undefined) {
      if (params.kind !== 'deposit' && params.kind !== 'withdrawal') {
        throw new StellarKitError(
          StellarErrorCode.INVALID_INPUT,
          'kind must be either "deposit" or "withdrawal".',
        );
      }
      query.kind = params.kind;
    }
    if (params.pagingId !== undefined) {
      query.paging_id = assertNonEmptyString(params.pagingId, 'pagingId');
    }
    if (params.lang !== undefined) query.lang = assertNonEmptyString(params.lang, 'lang');
    const baseUrl = await this.endpoint.resolve();
    const response = await anchorRequest<{ transactions: Sep6Transaction[] }>(baseUrl, {
      method: 'GET',
      path: '/transactions',
      query,
      jwt: token,
      fetchImpl: this.fetchImpl,
    });
    return response.transactions;
  }

  async pollTransaction(
    id: string,
    options: Sep6PollOptions = {},
    jwt?: string,
  ): Promise<Sep6Transaction> {
    const token = assertJwt(jwt ?? options.jwt, false);
    const transactionId = assertNonEmptyString(id, 'id');
    const pollIntervalMs = options.pollIntervalMs ?? 1000;
    const maxAttempts = options.maxAttempts ?? 30;
    validatePollOptions(pollIntervalMs, maxAttempts);
    const abortCtx = createManagedAbortContext({
      ...(options.signal !== undefined ? { signal: options.signal } : {}),
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    });
    let previousStatus: string | undefined;
    let cachedBaseUrl: string | undefined;
    try {
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        abortCtx.throwIfAborted();
        cachedBaseUrl ??= await this.endpoint.resolve();
        const response = await anchorRequest<{ transaction: Sep6Transaction }>(cachedBaseUrl, {
          method: 'GET',
          path: '/transaction',
          query: { id: transactionId },
          jwt: token,
          fetchImpl: this.fetchImpl,
        });
        const transaction = response.transaction;
        if (transaction.status !== previousStatus) {
          options.onStatusChange?.(transaction, previousStatus);
          previousStatus = transaction.status;
        }
        if (SEP6_TERMINAL_STATUSES.has(transaction.status)) {
          return transaction;
        }
        if (attempt < maxAttempts - 1 && pollIntervalMs > 0) {
          await abortCtx.sleep(pollIntervalMs);
        }
      }
      throw new StellarKitError(
        StellarErrorCode.TX_EXPIRED,
        `Timed out waiting for SEP-6 transaction "${transactionId}" after ${maxAttempts} attempts.`,
      );
    } finally {
      abortCtx.cleanup();
    }
  }
}
