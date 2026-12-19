import { StellarErrorCode, StellarKitError } from '../errors';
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

export interface Sep31ReceiveAsset {
  enabled: boolean;
  min_amount?: number;
  max_amount?: number;
  fee_fixed?: number;
  fee_percent?: number;
  sender_sep12_type?: string;
  receiver_sep12_type?: string;
  [key: string]: unknown;
}

export interface Sep31InfoResponse {
  receive: Record<string, Sep31ReceiveAsset>;
  [key: string]: unknown;
}

export interface Sep31Transaction {
  id: string;
  status: string;
  amount_in?: string;
  amount_out?: string;
  amount_fee?: string;
  asset_code?: string;
  quote_id?: string;
  sender_id?: string;
  receiver_id?: string;
  fields?: Record<string, unknown>;
  stellar_account_id?: string;
  stellar_memo?: string;
  stellar_memo_type?: string;
  required_info_message?: string;
  required_info_updates?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface Sep31CreateTransactionParams {
  amount: string | number;
  assetCode: string;
  quoteId?: string;
  senderId?: string;
  receiverId?: string;
  fields?: Record<string, unknown>;
}

export interface Sep31UpdateTransactionFields {
  transaction?: Record<string, unknown>;
  [key: string]: unknown;
}

function assertFields(
  fields: Record<string, unknown> | undefined,
  fieldName: string,
): Record<string, unknown> | undefined {
  if (fields === undefined) return undefined;
  if (typeof fields !== 'object' || fields === null || Array.isArray(fields)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${fieldName} must be a plain object.`,
    );
  }
  return fields;
}

/**
 * Client for SEP-0031 cross-border direct payments.
 * Discovers DIRECT_PAYMENT_SERVER from stellar.toml or accepts an HTTPS base URL.
 */
export class Sep31Client {
  private readonly endpoint: AnchorEndpoint;
  private readonly fetchImpl: typeof fetch | undefined;

  constructor(config: AnchorClientInit) {
    this.endpoint = new AnchorEndpoint(config, ['DIRECT_PAYMENT_SERVER'], 'SEP-31 client');
    this.fetchImpl = typeof config === 'object' && config !== null ? config.fetch : undefined;
  }

  static async fromDomain(
    domain: string,
    options?: Omit<AnchorClientOptions, 'baseUrl' | 'domain'>,
  ): Promise<Sep31Client> {
    const baseUrl = await discoverAnchorEndpoint(
      domain,
      ['DIRECT_PAYMENT_SERVER'],
      'SEP-31 client',
      options?.fetch,
    );
    return new Sep31Client({ baseUrl, ...(options?.fetch ? { fetch: options.fetch } : {}) });
  }

  async getInfo(): Promise<Sep31InfoResponse> {
    const baseUrl = await this.endpoint.resolve();
    return anchorRequest<Sep31InfoResponse>(baseUrl, {
      method: 'GET',
      path: '/info',
      fetchImpl: this.fetchImpl,
    });
  }

  async createTransaction(
    params: Sep31CreateTransactionParams,
    jwt: string,
  ): Promise<Sep31Transaction> {
    const token = assertJwt(jwt, true)!;
    const amount = assertValidPositiveAmount(params.amount, 'amount');
    const assetCode = assertValidAssetCode(params.assetCode, 'assetCode');
    const fields = assertFields(params.fields, 'fields');
    const body: Record<string, unknown> = { amount, asset_code: assetCode };
    if (params.quoteId !== undefined) {
      body.quote_id = assertNonEmptyString(params.quoteId, 'quoteId');
    }
    if (params.senderId !== undefined) {
      body.sender_id = assertNonEmptyString(params.senderId, 'senderId');
    }
    if (params.receiverId !== undefined) {
      body.receiver_id = assertNonEmptyString(params.receiverId, 'receiverId');
    }
    if (fields !== undefined) {
      body.fields = fields;
    }
    const baseUrl = await this.endpoint.resolve();
    return anchorRequest<Sep31Transaction>(baseUrl, {
      method: 'POST',
      path: '/transactions',
      json: body,
      jwt: token,
      fetchImpl: this.fetchImpl,
    });
  }

  async getTransaction(id: string, jwt: string): Promise<Sep31Transaction> {
    const transactionId = assertNonEmptyString(id, 'id');
    const token = assertJwt(jwt, true)!;
    const baseUrl = await this.endpoint.resolve();
    return anchorRequest<Sep31Transaction>(baseUrl, {
      method: 'GET',
      path: `/transactions/${encodeURIComponent(transactionId)}`,
      jwt: token,
      fetchImpl: this.fetchImpl,
    });
  }

  async updateTransaction(
    id: string,
    fields: Sep31UpdateTransactionFields,
    jwt: string,
  ): Promise<Sep31Transaction> {
    const transactionId = assertNonEmptyString(id, 'id');
    const token = assertJwt(jwt, true)!;
    const validatedFields = assertFields(fields, 'fields');
    const baseUrl = await this.endpoint.resolve();
    return anchorRequest<Sep31Transaction>(baseUrl, {
      method: 'PATCH',
      path: `/transactions/${encodeURIComponent(transactionId)}`,
      json: { fields: validatedFields },
      jwt: token,
      fetchImpl: this.fetchImpl,
    });
  }
}
