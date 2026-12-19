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

export interface Sep24AssetInfo {
  enabled: boolean;
  min_amount?: number;
  max_amount?: number;
  fee_fixed?: number;
  fee_percent?: number;
  [key: string]: unknown;
}

export interface Sep24InfoResponse {
  assets: Record<string, Sep24AssetInfo>;
  [key: string]: unknown;
}

export interface Sep24InteractiveResponse {
  type: 'interactive_customer_info_needed' | string;
  url: string;
  id: string;
  [key: string]: unknown;
}

export interface Sep24Transaction {
  id: string;
  kind?: 'deposit' | 'withdrawal' | string;
  status: string;
  status_eta?: number;
  kyc_verified?: boolean;
  more_info_url?: string;
  amount_in?: string;
  amount_out?: string;
  amount_fee?: string;
  quote_id?: string;
  message?: string;
  started_at?: string;
  updated_at?: string;
  completed_at?: string;
  [key: string]: unknown;
}

export interface Sep24InteractiveParams {
  assetCode: string;
  assetIssuer?: string;
  amount?: string | number;
  account?: string;
  memo?: string;
  memoType?: string;
  quoteId?: string;
  customerId?: string;
  lang?: string;
  claimableBalanceSupported?: boolean;
  fields?: Record<string, string | number | boolean | undefined>;
}

export interface Sep24PollOptions {
  pollIntervalMs?: number;
  maxAttempts?: number;
  onStatusChange?: (transaction: Sep24Transaction, previousStatus?: string) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface Sep24PostMessageOptions {
  expectedOrigin: string;
  transactionId: string;
  onUpdate: (transaction: Sep24Transaction) => void;
  signal?: AbortSignal;
}

const SEP24_TERMINAL_STATUSES = new Set(['completed', 'error', 'refunded', 'expired']);

function buildInteractiveForm(
  params: Sep24InteractiveParams,
): Record<string, string | number | boolean | undefined> {
  const assetCode = assertValidAssetCode(params.assetCode, 'assetCode');
  const form: Record<string, string | number | boolean | undefined> = {
    asset_code: assetCode,
  };
  if (params.assetIssuer !== undefined) {
    form.asset_issuer = assertNonEmptyString(params.assetIssuer, 'assetIssuer');
  }
  if (params.amount !== undefined) {
    form.amount = assertValidPositiveAmount(params.amount, 'amount');
  }
  if (params.account !== undefined) {
    form.account = assertNonEmptyString(params.account, 'account');
  }
  if (params.memo !== undefined) {
    form.memo = params.memo;
  }
  if (params.memoType !== undefined) {
    form.memo_type = assertNonEmptyString(params.memoType, 'memoType');
  }
  if (params.quoteId !== undefined) {
    form.quote_id = assertNonEmptyString(params.quoteId, 'quoteId');
  }
  if (params.customerId !== undefined) {
    form.customer_id = assertNonEmptyString(params.customerId, 'customerId');
  }
  if (params.lang !== undefined) {
    form.lang = assertNonEmptyString(params.lang, 'lang');
  }
  if (params.claimableBalanceSupported !== undefined) {
    form.claimable_balance_supported = params.claimableBalanceSupported;
  }
  if (params.fields !== undefined) {
    if (
      typeof params.fields !== 'object' ||
      params.fields === null ||
      Array.isArray(params.fields)
    ) {
      throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'fields must be a plain object.');
    }
    for (const [key, value] of Object.entries(params.fields)) {
      if (value !== undefined) {
        form[assertNonEmptyString(key, 'fields key')] = value;
      }
    }
  }
  return form;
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

function normalizeExpectedOrigin(expectedOrigin: string): string {
  const raw = assertNonEmptyString(expectedOrigin, 'expectedOrigin');
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `Invalid expectedOrigin URL: "${raw}".`,
    );
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'expectedOrigin must use http or https.',
    );
  }
  if (parsed.username || parsed.password) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'expectedOrigin must not contain embedded credentials.',
    );
  }
  return parsed.origin;
}

/**
 * Client for SEP-0024 interactive hosted deposits and withdrawals.
 * REST methods do not touch browser globals and work in SSR or Node.
 */
export class Sep24Client {
  private readonly endpoint: AnchorEndpoint;
  private readonly fetchImpl: typeof fetch | undefined;

  constructor(config: AnchorClientInit) {
    this.endpoint = new AnchorEndpoint(
      config,
      ['TRANSFER_SERVER_SEP0024', 'TRANSFER_SERVER'],
      'SEP-24 client',
    );
    this.fetchImpl = typeof config === 'object' && config !== null ? config.fetch : undefined;
  }

  static async fromDomain(
    domain: string,
    options?: Omit<AnchorClientOptions, 'baseUrl' | 'domain'>,
  ): Promise<Sep24Client> {
    const baseUrl = await discoverAnchorEndpoint(
      domain,
      ['TRANSFER_SERVER_SEP0024', 'TRANSFER_SERVER'],
      'SEP-24 client',
      options?.fetch,
    );
    return new Sep24Client({ baseUrl, ...(options?.fetch ? { fetch: options.fetch } : {}) });
  }

  async getInfo(): Promise<Sep24InfoResponse> {
    const baseUrl = await this.endpoint.resolve();
    return anchorRequest<Sep24InfoResponse>(baseUrl, {
      method: 'GET',
      path: '/info',
      fetchImpl: this.fetchImpl,
    });
  }

  async startDeposit(
    params: Sep24InteractiveParams,
    jwt: string,
  ): Promise<Sep24InteractiveResponse> {
    return this.startInteractive('/transactions/deposit/interactive', params, jwt);
  }

  async startWithdraw(
    params: Sep24InteractiveParams,
    jwt: string,
  ): Promise<Sep24InteractiveResponse> {
    return this.startInteractive('/transactions/withdraw/interactive', params, jwt);
  }

  private async startInteractive(
    path: string,
    params: Sep24InteractiveParams,
    jwt: string,
  ): Promise<Sep24InteractiveResponse> {
    const token = assertJwt(jwt, true)!;
    const form = buildInteractiveForm(params);
    const baseUrl = await this.endpoint.resolve();
    return anchorRequest<Sep24InteractiveResponse>(baseUrl, {
      method: 'POST',
      path,
      form,
      jwt: token,
      fetchImpl: this.fetchImpl,
    });
  }

  async getTransaction(id: string, jwt: string): Promise<Sep24Transaction> {
    const transactionId = assertNonEmptyString(id, 'id');
    const token = assertJwt(jwt, true)!;
    const baseUrl = await this.endpoint.resolve();
    const response = await anchorRequest<{ transaction: Sep24Transaction }>(baseUrl, {
      method: 'GET',
      path: '/transaction',
      query: { id: transactionId },
      jwt: token,
      fetchImpl: this.fetchImpl,
    });
    return response.transaction;
  }

  async pollUntilTerminal(
    id: string,
    jwt: string,
    options: Sep24PollOptions = {},
  ): Promise<Sep24Transaction> {
    const token = assertJwt(jwt, true)!;
    const transactionId = assertNonEmptyString(id, 'id');
    const pollIntervalMs = options.pollIntervalMs ?? 1000;
    const maxAttempts = options.maxAttempts ?? 30;
    validatePollOptions(pollIntervalMs, maxAttempts);
    const abortCtx = createManagedAbortContext({
      ...(options.signal !== undefined ? { signal: options.signal } : {}),
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
    });
    let previousStatus: string | undefined;
    try {
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        abortCtx.throwIfAborted();
        const transaction = await anchorRequest<{ transaction: Sep24Transaction }>(
          await this.endpoint.resolve(),
          {
            method: 'GET',
            path: '/transaction',
            query: { id: transactionId },
            jwt: token,
            fetchImpl: this.fetchImpl,
          },
        ).then((response) => response.transaction);

        if (transaction.status !== previousStatus) {
          options.onStatusChange?.(transaction, previousStatus);
          previousStatus = transaction.status;
        }
        if (SEP24_TERMINAL_STATUSES.has(transaction.status)) {
          return transaction;
        }
        if (attempt < maxAttempts - 1 && pollIntervalMs > 0) {
          await abortCtx.sleep(pollIntervalMs);
        }
      }
      throw new StellarKitError(
        StellarErrorCode.TX_EXPIRED,
        `Timed out waiting for SEP-24 transaction "${transactionId}" after ${maxAttempts} attempts.`,
      );
    } finally {
      abortCtx.cleanup();
    }
  }
}

/**
 * Listens for SEP-24 interactive popup `postMessage` callbacks.
 * Rejects callbacks from any origin other than the exact `expectedOrigin`.
 * Returns an idempotent unsubscribe function.
 */
export function listenForSep24PostMessage(options: Sep24PostMessageOptions): () => void {
  if (
    typeof window === 'undefined' ||
    typeof window.addEventListener !== 'function' ||
    typeof window.removeEventListener !== 'function'
  ) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'listenForSep24PostMessage is only available in a browser environment.',
    );
  }
  const expectedOrigin = normalizeExpectedOrigin(options.expectedOrigin);
  const transactionId = assertNonEmptyString(options.transactionId, 'transactionId');
  if (typeof options.onUpdate !== 'function') {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, 'onUpdate must be a function.');
  }
  if (options.signal?.aborted) {
    return () => {};
  }

  let active = true;
  const cleanup = (): void => {
    if (!active) return;
    active = false;
    window.removeEventListener('message', handleMessage);
    options.signal?.removeEventListener('abort', cleanup);
  };
  const handleMessage = (event: MessageEvent): void => {
    if (!active) return;
    if (event.origin !== expectedOrigin) return;
    const data = event.data as unknown;
    if (!data || typeof data !== 'object' || Array.isArray(data)) return;
    const record = data as Record<string, unknown>;
    if (record.source !== undefined && record.source !== 'sep24') return;
    const nested = record.transaction;
    const transaction = (
      nested && typeof nested === 'object' && !Array.isArray(nested) ? nested : record
    ) as Partial<Sep24Transaction>;
    if (transaction.id !== transactionId) return;
    options.onUpdate(transaction as Sep24Transaction);
  };

  window.addEventListener('message', handleMessage);
  options.signal?.addEventListener('abort', cleanup, { once: true });
  return cleanup;
}
