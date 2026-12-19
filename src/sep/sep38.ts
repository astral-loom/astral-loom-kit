import { StellarErrorCode, StellarKitError } from '../errors';

const STELLAR_ASSET_PATTERN = /^stellar:[A-Z0-9]{1,12}:G[A-Z2-7]{55}$/;
const ISO4217_ASSET_PATTERN = /^iso4217:[A-Z]{3}$/;
const NATIVE_ASSET = 'stellar:native';

/**
 * Parameters accepted by the SEP-38 `GET /prices` endpoint.
 *
 * Provide either `sell_asset` or `buy_asset`, but not both.
 *
 * @example
 * ```ts
 * import type { Sep38PricesParams } from 'astral-loom-kit';
 *
 * const params: Sep38PricesParams = {
 *   sell_asset: 'iso4217:USD',
 *   sell_amount: '100',
 * };
 * ```
 */
export interface Sep38PricesParams {
  /** Asset the client wants to sell, in SEP-38 asset identifier format. */
  sell_asset?: string;
  /** Asset the client wants to buy, in SEP-38 asset identifier format. */
  buy_asset?: string;
  /** Amount of `sell_asset` to quote. */
  sell_amount?: string;
  /** Amount of `buy_asset` to quote. */
  buy_amount?: string;
  /** Optional delivery method used to sell the off-chain asset. */
  sell_delivery_method?: string;
  /** Optional delivery method used to buy the off-chain asset. */
  buy_delivery_method?: string;
  /** Optional ISO 3166-2 or ISO 3166-1 alpha-2 country code. */
  country_code?: string;
}

/**
 * Parameters accepted by the SEP-38 `GET /price` and `POST /quote` endpoints.
 *
 * @example
 * ```ts
 * import type { Sep38PriceParams } from 'astral-loom-kit';
 *
 * const params: Sep38PriceParams = {
 *   sell_asset: 'iso4217:USD',
 *   buy_asset: 'stellar:USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
 *   sell_amount: '100',
 * };
 * ```
 */
export interface Sep38PriceParams {
  /** Asset the client wants to sell, in SEP-38 asset identifier format. */
  sell_asset: string;
  /** Asset the client wants to buy, in SEP-38 asset identifier format. */
  buy_asset: string;
  /** Amount of `sell_asset` to exchange. Provide this or `buy_amount`, not both. */
  sell_amount?: string;
  /** Amount of `buy_asset` to buy. Provide this or `sell_amount`, not both. */
  buy_amount?: string;
  /** Optional delivery method used to sell the off-chain asset. */
  sell_delivery_method?: string;
  /** Optional delivery method used to buy the off-chain asset. */
  buy_delivery_method?: string;
  /** Optional ISO 3166-2 or ISO 3166-1 alpha-2 country code. */
  country_code?: string;
  /** Optional context for the quote, such as `sep6`, `sep24` or `sep31`. */
  context?: string;
}

/**
 * Parameters accepted by the SEP-38 `POST /quote` endpoint.
 *
 * @example
 * ```ts
 * import type { Sep38QuoteParams } from 'astral-loom-kit';
 *
 * const params: Sep38QuoteParams = {
 *   sell_asset: 'iso4217:USD',
 *   buy_asset: 'stellar:native',
 *   sell_amount: '50',
 *   context: 'sep6',
 * };
 * ```
 */
export interface Sep38QuoteParams extends Sep38PriceParams {
  /** Optional UTC ISO 8601 timestamp for the earliest acceptable quote expiration. */
  expire_after?: string;
}

/**
 * A delivery method supported by an anchor for an off-chain asset.
 *
 * @example
 * ```ts
 * import type { Sep38DeliveryMethod } from 'astral-loom-kit';
 *
 * const method: Sep38DeliveryMethod = {
 *   name: 'PIX',
 *   description: 'Send BRL to a PIX key.',
 * };
 * ```
 */
export interface Sep38DeliveryMethod {
  /** Machine-readable delivery method name used in quote requests. */
  name: string;
  /** Human-readable description of the delivery method. */
  description: string;
}

/**
 * A single asset entry returned by SEP-38 `GET /info`.
 *
 * @example
 * ```ts
 * import type { Sep38AssetInfo } from 'astral-loom-kit';
 *
 * const asset: Sep38AssetInfo = {
 *   asset: 'stellar:USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
 * };
 * ```
 */
export interface Sep38AssetInfo {
  /** Asset identifier in SEP-38 format. */
  asset: string;
  /** Delivery methods supported when selling this asset. */
  sell_delivery_methods?: Sep38DeliveryMethod[];
  /** Delivery methods supported when buying this asset. */
  buy_delivery_methods?: Sep38DeliveryMethod[];
  /** Country codes where the anchor supports this asset. */
  country_codes?: string[];
  /** Additional anchor-specific fields. */
  [key: string]: unknown;
}

/**
 * Response body returned by SEP-38 `GET /info`.
 *
 * @example
 * ```ts
 * import type { Sep38InfoResponse } from 'astral-loom-kit';
 *
 * const info: Sep38InfoResponse = { assets: [] };
 * ```
 */
export interface Sep38InfoResponse {
  /** Assets that the anchor supports for exchange quotes. */
  assets: Sep38AssetInfo[];
}

/**
 * A price entry returned inside SEP-38 `GET /prices` responses.
 *
 * @example
 * ```ts
 * import type { Sep38PriceEntry } from 'astral-loom-kit';
 *
 * const entry: Sep38PriceEntry = { asset: 'iso4217:USD', price: '1.00', decimals: 2 };
 * ```
 */
export interface Sep38PriceEntry {
  /** Asset identifier in SEP-38 format. */
  asset: string;
  /** Price for one unit of `asset`. */
  price: string;
  /** Number of decimals needed to represent `asset`. */
  decimals: number;
  /** Additional anchor-specific fields. */
  [key: string]: unknown;
}

/**
 * Response body returned by SEP-38 `GET /prices`.
 *
 * At least one of `buy_assets` or `sell_assets` is present depending on the
 * requested side of the trade.
 *
 * @example
 * ```ts
 * import type { Sep38PricesResponse } from 'astral-loom-kit';
 *
 * const prices: Sep38PricesResponse = { buy_assets: [] };
 * ```
 */
export interface Sep38PricesResponse {
  /** Prices for assets the client can buy. */
  buy_assets?: Sep38PriceEntry[];
  /** Prices for assets the client can sell. */
  sell_assets?: Sep38PriceEntry[];
}

/**
 * Response body returned by SEP-38 `GET /price`.
 *
 * @example
 * ```ts
 * import type { Sep38IndicativePrice } from 'astral-loom-kit';
 *
 * const price: Sep38IndicativePrice = {
 *   price: '1.00',
 *   sell_amount: '100',
 *   buy_amount: '100',
 * };
 * ```
 */
export interface Sep38IndicativePrice {
  /** Indicative price for one unit of `buy_asset` in terms of `sell_asset`. */
  price: string;
  /** Total price including fees. */
  total_price?: string;
  /** Amount of `sell_asset` to be exchanged. */
  sell_amount?: string;
  /** Amount of `buy_asset` to be received. */
  buy_amount?: string;
  /** Asset being sold. */
  sell_asset?: string;
  /** Asset being bought. */
  buy_asset?: string;
  /** Optional fee breakdown. */
  fee?: unknown;
  /** Additional anchor-specific fields. */
  [key: string]: unknown;
}

/**
 * A firm quote returned by SEP-38 `POST /quote` or `GET /quote/:id`.
 *
 * @example
 * ```ts
 * import { isQuoteExpired, type Sep38Quote } from 'astral-loom-kit';
 *
 * const quote: Sep38Quote = {
 *   id: 'quote-1',
 *   expires_at: '2030-01-01T00:00:00Z',
 *   price: '1.00',
 *   sell_asset: 'iso4217:USD',
 *   sell_amount: '100',
 *   buy_asset: 'stellar:native',
 *   buy_amount: '100',
 * };
 * console.log(isQuoteExpired(quote));
 * ```
 */
export interface Sep38Quote {
  /** Unique identifier for the quote. */
  id: string;
  /** UTC ISO 8601 timestamp when the quote expires. */
  expires_at: string;
  /** Conversion price for one unit of `buy_asset` in terms of `sell_asset`. */
  price: string;
  /** Total price including fees. */
  total_price?: string;
  /** Asset the client wants to sell. */
  sell_asset: string;
  /** Amount of `sell_asset` to exchange. */
  sell_amount: string;
  /** Asset the client wants to buy. */
  buy_asset: string;
  /** Amount of `buy_asset` to receive. */
  buy_amount: string;
  /** Optional fee breakdown. */
  fee?: unknown;
  /** Additional anchor-specific fields. */
  [key: string]: unknown;
}

/**
 * Options accepted by the `Sep38Client` constructor.
 *
 * @example
 * ```ts
 * import type { Sep38ClientOptions } from 'astral-loom-kit';
 *
 * const options: Sep38ClientOptions = { fetch: fetch };
 * ```
 */
export interface Sep38ClientOptions {
  /** Custom fetch implementation, useful for testing or custom HTTP clients. */
  fetch?: typeof globalThis.fetch;
}

/**
 * Check whether a value is a valid SEP-38 asset identifier.
 *
 * Valid forms are `stellar:<CODE>:<ISSUER>`, `iso4217:<CODE>` and
 * `stellar:native`.
 *
 * @param asset - Asset identifier to check.
 * @returns `true` when the identifier uses a supported SEP-38 format.
 *
 * @example
 * ```ts
 * import { isValidSep38Asset } from 'astral-loom-kit';
 *
 * console.log(isValidSep38Asset('iso4217:USD')); // true
 * console.log(isValidSep38Asset('stellar:XLM')); // false
 * ```
 */
export function isValidSep38Asset(asset: string): boolean {
  if (typeof asset !== 'string') return false;
  return (
    asset === NATIVE_ASSET || STELLAR_ASSET_PATTERN.test(asset) || ISO4217_ASSET_PATTERN.test(asset)
  );
}

/**
 * Validate a SEP-38 asset identifier and return it unchanged.
 *
 * @param asset - Asset identifier to validate.
 * @returns The same asset identifier.
 * @throws {StellarKitError} When the asset identifier is not valid SEP-38 syntax.
 *
 * @example
 * ```ts
 * import { validateSep38Asset } from 'astral-loom-kit';
 *
 * validateSep38Asset('iso4217:USD');
 * ```
 */
export function validateSep38Asset(asset: string): string {
  if (!isValidSep38Asset(asset)) {
    throw new StellarKitError(
      StellarErrorCode.VALIDATION_ERROR,
      `Invalid SEP-38 asset identifier "${String(asset)}". Expected "stellar:<CODE>:<ISSUER>", "stellar:native" or "iso4217:<CODE>".`,
    );
  }
  return asset;
}

/**
 * Check whether a SEP-38 firm quote has expired.
 *
 * A quote is expired when the current time is equal to or later than its
 * `expires_at` timestamp. Timestamps without a timezone are treated as UTC,
 * as required by SEP-38. Missing or invalid timestamps are treated as expired.
 *
 * @param quote - Quote object with an `expires_at` field, or a timestamp string.
 * @param now - Current time to compare against. Defaults to `new Date()`.
 * @returns `true` when the quote is expired.
 *
 * @example
 * ```ts
 * import { isQuoteExpired } from 'astral-loom-kit';
 *
 * const expired = isQuoteExpired({ expires_at: '2020-01-01T00:00:00Z' });
 * console.log(expired); // true
 * ```
 */
export function isQuoteExpired(
  quote: Pick<Sep38Quote, 'expires_at'> | string,
  now: Date = new Date(),
): boolean {
  const raw = typeof quote === 'string' ? quote : quote?.expires_at;
  if (typeof raw !== 'string' || raw.trim() === '') return true;

  const value = raw.trim();
  const hasTimezone = /(?:z|[+-]\d{2}:?\d{2})$/i.test(value);
  const timestamp = Date.parse(hasTimezone ? value : `${value}Z`);
  if (Number.isNaN(timestamp)) return true;

  return timestamp <= now.getTime();
}

function requireJwt(jwt: string): string {
  if (typeof jwt !== 'string' || jwt.trim() === '') {
    throw new StellarKitError(
      StellarErrorCode.VALIDATION_ERROR,
      'A SEP-10 JWT is required for this SEP-38 endpoint.',
    );
  }
  return jwt;
}

function buildQuery(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  }
  const query = search.toString();
  return query ? `?${query}` : '';
}

function validatePricesParams(params: Sep38PricesParams): void {
  if (!params || typeof params !== 'object') {
    throw new StellarKitError(StellarErrorCode.VALIDATION_ERROR, 'Prices parameters are required.');
  }
  const { sell_asset, buy_asset } = params;
  if (!sell_asset && !buy_asset) {
    throw new StellarKitError(
      StellarErrorCode.VALIDATION_ERROR,
      'Provide either sell_asset or buy_asset.',
    );
  }
  if (sell_asset && buy_asset) {
    throw new StellarKitError(
      StellarErrorCode.VALIDATION_ERROR,
      'Provide either sell_asset or buy_asset, not both.',
    );
  }
  if (sell_asset) validateSep38Asset(sell_asset);
  if (buy_asset) validateSep38Asset(buy_asset);
}

function validatePriceParams(params: Sep38PriceParams): void {
  if (!params || typeof params !== 'object') {
    throw new StellarKitError(StellarErrorCode.VALIDATION_ERROR, 'Price parameters are required.');
  }
  if (!params.sell_asset || !params.buy_asset) {
    throw new StellarKitError(
      StellarErrorCode.VALIDATION_ERROR,
      'Both sell_asset and buy_asset are required.',
    );
  }
  validateSep38Asset(params.sell_asset);
  validateSep38Asset(params.buy_asset);

  const hasSellAmount = params.sell_amount !== undefined;
  const hasBuyAmount = params.buy_amount !== undefined;
  if (hasSellAmount === hasBuyAmount) {
    throw new StellarKitError(
      StellarErrorCode.VALIDATION_ERROR,
      'Provide either sell_amount or buy_amount, not both.',
    );
  }
  const amount = hasSellAmount ? params.sell_amount : params.buy_amount;
  if (typeof amount !== 'string' || amount.trim() === '' || Number.isNaN(Number(amount))) {
    throw new StellarKitError(
      StellarErrorCode.VALIDATION_ERROR,
      'The quote amount must be a numeric string.',
    );
  }
}

/**
 * Client for a SEP-0038 anchor quote server.
 *
 * It covers `GET /info`, `GET /prices`, `GET /price`, `POST /quote` and
 * `GET /quote/:id`. Asset identifiers are validated before any HTTP call. All
 * HTTP failures are thrown as `StellarKitError`.
 *
 * @example
 * ```ts
 * import { Sep38Client } from 'astral-loom-kit';
 *
 * const client = new Sep38Client('https://anchor.example.com/sep38');
 * const info = await client.getInfo();
 * console.log(info.assets);
 * ```
 */
export class Sep38Client {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof globalThis.fetch;

  /**
   * Create a SEP-38 client.
   *
   * @param baseUrl - Base URL of the anchor quote server, without a trailing slash.
   * @param options - Optional client options such as a custom fetch implementation.
   * @throws {StellarKitError} When the base URL is invalid.
   *
   * @example
   * ```ts
   * import { Sep38Client } from 'astral-loom-kit';
   *
   * const client = new Sep38Client('https://anchor.example.com/sep38');
   * ```
   */
  constructor(baseUrl: string, options: Sep38ClientOptions = {}) {
    if (typeof baseUrl !== 'string' || baseUrl.trim() === '') {
      throw new StellarKitError(StellarErrorCode.VALIDATION_ERROR, 'A base URL is required.');
    }
    try {
      new URL(baseUrl);
    } catch {
      throw new StellarKitError(
        StellarErrorCode.VALIDATION_ERROR,
        `Invalid SEP-38 base URL "${baseUrl}".`,
      );
    }
    this.baseUrl = stripTrailingSlashes(baseUrl);
    const fetchImpl = options.fetch ?? globalThis.fetch;
    if (typeof fetchImpl !== 'function') {
      throw new StellarKitError(
        StellarErrorCode.VALIDATION_ERROR,
        'No fetch implementation is available in this environment.',
      );
    }
    this.fetchImpl = fetchImpl.bind(options.fetch ? undefined : globalThis);
  }

  /**
   * Fetch the anchor's supported assets from `GET /info`.
   *
   * @param jwt - Optional SEP-10 JWT for a personalized response.
   * @returns The anchor info response with supported assets.
   *
   * @example
   * ```ts
   * import { Sep38Client } from 'astral-loom-kit';
   *
   * const client = new Sep38Client('https://anchor.example.com/sep38');
   * const { assets } = await client.getInfo();
   * ```
   */
  async getInfo(jwt?: string): Promise<Sep38InfoResponse> {
    return this.request<Sep38InfoResponse>('/info', {}, jwt);
  }

  /**
   * Fetch indicative prices from `GET /prices`.
   *
   * @param params - Query parameters with either `sell_asset` or `buy_asset`.
   * @param jwt - Optional SEP-10 JWT for a personalized response.
   * @returns Indicative prices for the requested side of the trade.
   * @throws {StellarKitError} When parameters or asset identifiers are invalid, or the HTTP call fails.
   *
   * @example
   * ```ts
   * import { Sep38Client } from 'astral-loom-kit';
   *
   * const client = new Sep38Client('https://anchor.example.com/sep38');
   * const prices = await client.getPrices({ sell_asset: 'iso4217:USD', sell_amount: '100' });
   * ```
   */
  async getPrices(params: Sep38PricesParams, jwt?: string): Promise<Sep38PricesResponse> {
    validatePricesParams(params);
    const query = buildQuery(params as unknown as Record<string, unknown>);
    return this.request<Sep38PricesResponse>(`/prices${query}`, {}, jwt);
  }

  /**
   * Fetch an indicative price from `GET /price`.
   *
   * @param params - Asset pair and one amount for the trade.
   * @param jwt - Optional SEP-10 JWT for a personalized response.
   * @returns The indicative price response.
   * @throws {StellarKitError} When parameters or asset identifiers are invalid, or the HTTP call fails.
   *
   * @example
   * ```ts
   * import { Sep38Client } from 'astral-loom-kit';
   *
   * const client = new Sep38Client('https://anchor.example.com/sep38');
   * const price = await client.getIndicativePrice({
   *   sell_asset: 'iso4217:USD',
   *   buy_asset: 'stellar:native',
   *   sell_amount: '100',
   * });
   * ```
   */
  async getIndicativePrice(params: Sep38PriceParams, jwt?: string): Promise<Sep38IndicativePrice> {
    validatePriceParams(params);
    const query = buildQuery(params as unknown as Record<string, unknown>);
    return this.request<Sep38IndicativePrice>(`/price${query}`, {}, jwt);
  }

  /**
   * Request a firm quote from `POST /quote`.
   *
   * @param params - Asset pair, one amount and optional quote options.
   * @param jwt - Required SEP-10 JWT for authentication.
   * @returns The firm quote with its expiration timestamp.
   * @throws {StellarKitError} When the JWT or parameters are invalid, or the HTTP call fails.
   *
   * @example
   * ```ts
   * import { Sep38Client } from 'astral-loom-kit';
   *
   * const client = new Sep38Client('https://anchor.example.com/sep38');
   * const quote = await client.createFirmQuote(
   *   { sell_asset: 'iso4217:USD', buy_asset: 'stellar:native', sell_amount: '100' },
   *   'sep10-jwt',
   * );
   * ```
   */
  async createFirmQuote(params: Sep38QuoteParams, jwt: string): Promise<Sep38Quote> {
    const token = requireJwt(jwt);
    validatePriceParams(params);
    return this.request<Sep38Quote>(
      '/quote',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      },
      token,
    );
  }

  /**
   * Fetch an existing firm quote from `GET /quote/:id`.
   *
   * @param id - Quote identifier returned by `createFirmQuote`.
   * @param jwt - Required SEP-10 JWT for authentication.
   * @returns The firm quote details.
   * @throws {StellarKitError} When the id or JWT is invalid, or the HTTP call fails.
   *
   * @example
   * ```ts
   * import { Sep38Client } from 'astral-loom-kit';
   *
   * const client = new Sep38Client('https://anchor.example.com/sep38');
   * const quote = await client.getQuote('quote-1', 'sep10-jwt');
   * ```
   */
  async getQuote(id: string, jwt: string): Promise<Sep38Quote> {
    const token = requireJwt(jwt);
    if (typeof id !== 'string' || id.trim() === '') {
      throw new StellarKitError(StellarErrorCode.VALIDATION_ERROR, 'A quote id is required.');
    }
    return this.request<Sep38Quote>(`/quote/${encodeURIComponent(id)}`, {}, token);
  }

  private async request<T>(path: string, init: RequestInit = {}, jwt?: string): Promise<T> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(init.headers as Record<string, string> | undefined),
    };
    if (jwt !== undefined) {
      headers.Authorization = `Bearer ${jwt}`;
    }

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, { ...init, headers });
    } catch (error) {
      throw StellarKitError.from(error);
    }

    const payload = (await response.json().catch(() => null)) as unknown;
    if (!response.ok) {
      const errorMessage =
        payload &&
        typeof payload === 'object' &&
        'error' in payload &&
        typeof payload.error === 'string'
          ? payload.error
          : `SEP-38 request failed with status ${response.status}.`;
      throw new StellarKitError(StellarErrorCode.HTTP_ERROR, errorMessage, {
        status: response.status,
        body: payload,
      });
    }

    if (payload === null) {
      throw new StellarKitError(
        StellarErrorCode.HTTP_ERROR,
        'SEP-38 server returned an invalid JSON response.',
      );
    }

    return payload as T;
  }
}

function stripTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value.charAt(end - 1) === '/') {
    end -= 1;
  }
  return value.slice(0, end);
}
