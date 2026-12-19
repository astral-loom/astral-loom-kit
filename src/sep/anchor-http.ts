import {
  mapStellarError,
  parseRetryAfterMs,
  StellarErrorCode,
  StellarKitError,
  type AnchorErrorMetadata,
  type StellarKitErrorMeta,
} from '../errors';
import { assertHttpsEndpoint, normalizeAnchorDomain } from './anchor-url';
import { fetchStellarToml } from './toml';

export { assertHttpsEndpoint, normalizeAnchorDomain } from './anchor-url';

// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_REGEX = /[\x00-\x1F\x7F]/;

export interface AnchorClientOptions {
  /** Explicit anchor base URL. Must use HTTPS. */
  baseUrl?: string;
  /** Anchor domain used to discover the server URL from stellar.toml. */
  domain?: string;
  /** Optional fetch implementation for tests or custom runtimes. */
  fetch?: typeof fetch;
}

export type AnchorClientInit = string | AnchorClientOptions;

interface ParsedAnchorClientConfig {
  baseUrl?: string;
  domain?: string;
  fetchImpl?: typeof fetch | undefined;
}

function parseAnchorClientConfig(
  config: AnchorClientInit,
  label: string,
): ParsedAnchorClientConfig {
  if (typeof config === 'string') {
    const trimmed = config.trim();
    if (!trimmed) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        `${label} requires an anchor domain or HTTPS base URL.`,
      );
    }
    if (trimmed.includes('://')) {
      return { baseUrl: assertHttpsEndpoint(trimmed, `${label} baseUrl`) };
    }
    return { domain: normalizeAnchorDomain(trimmed) };
  }
  if (!config || typeof config !== 'object') {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${label} requires an anchor domain or HTTPS base URL.`,
    );
  }
  if (config.baseUrl !== undefined && config.domain !== undefined) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${label} accepts either baseUrl or domain, not both.`,
    );
  }
  if (config.baseUrl === undefined && config.domain === undefined) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${label} requires either baseUrl or domain.`,
    );
  }
  return {
    ...(config.baseUrl !== undefined
      ? { baseUrl: assertHttpsEndpoint(config.baseUrl, `${label} baseUrl`) }
      : {}),
    ...(config.domain !== undefined ? { domain: normalizeAnchorDomain(config.domain) } : {}),
    ...(config.fetch !== undefined ? { fetchImpl: config.fetch } : {}),
  };
}

async function discoverAnchorBaseUrl(
  domain: string,
  tomlKeys: string[],
  label: string,
  fetchImpl?: typeof fetch,
): Promise<string> {
  const normalizedDomain = normalizeAnchorDomain(domain);
  const toml = await fetchStellarToml(
    normalizedDomain,
    fetchImpl ? { fetchFn: fetchImpl } : undefined,
  );
  for (const key of tomlKeys) {
    const value = toml[key];
    if (typeof value === 'string' && value.trim()) {
      return assertHttpsEndpoint(value, `${label} ${key}`);
    }
  }
  throw new StellarKitError(
    StellarErrorCode.INVALID_INPUT,
    `Anchor "${normalizedDomain}" does not advertise ${tomlKeys.join(' or ')} in stellar.toml.`,
  );
}

/**
 * Resolves an explicit base URL or lazily discovers it from stellar.toml.
 */
export class AnchorEndpoint {
  private readonly baseUrl: string | undefined;
  private readonly domain: string | undefined;
  private readonly fetchImpl: typeof fetch | undefined;
  private pending: Promise<string> | undefined;

  constructor(
    config: AnchorClientInit,
    private readonly tomlKeys: string[],
    private readonly label: string,
  ) {
    const parsed = parseAnchorClientConfig(config, label);
    this.baseUrl = parsed.baseUrl;
    this.domain = parsed.domain;
    this.fetchImpl = parsed.fetchImpl;
  }

  resolve(): Promise<string> {
    if (this.baseUrl) {
      return Promise.resolve(this.baseUrl);
    }
    if (!this.pending) {
      this.pending = discoverAnchorBaseUrl(
        this.domain!,
        this.tomlKeys,
        this.label,
        this.fetchImpl,
      ).catch((error: unknown) => {
        this.pending = undefined;
        throw error;
      });
    }
    return this.pending;
  }
}

/**
 * Creates a client from an anchor domain after eagerly resolving stellar.toml.
 */
export async function discoverAnchorEndpoint(
  domain: string,
  tomlKeys: string[],
  label: string,
  fetchImpl?: typeof fetch,
): Promise<string> {
  return discoverAnchorBaseUrl(domain, tomlKeys, label, fetchImpl);
}

export function assertJwt(jwt: string | undefined, required: boolean): string | undefined {
  if (jwt === undefined) {
    if (required) {
      throw new StellarKitError(
        StellarErrorCode.INVALID_INPUT,
        'A SEP-0010 JWT is required for this anchor request.',
      );
    }
    return undefined;
  }
  if (typeof jwt !== 'string' || !jwt.trim()) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'SEP-0010 JWT must be a non-empty string.',
    );
  }
  const trimmed = jwt.trim();
  if (CONTROL_CHAR_REGEX.test(trimmed) || /\s/.test(trimmed)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'SEP-0010 JWT must not contain whitespace or control characters.',
    );
  }
  return trimmed;
}

function redact(value: string, jwt?: string): string {
  if (!jwt) {
    return value;
  }
  return value.split(jwt).join('[REDACTED]');
}

export function assertNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${fieldName} must be a non-empty string.`,
    );
  }
  const trimmed = value.trim();
  if (CONTROL_CHAR_REGEX.test(trimmed)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${fieldName} must not contain control characters.`,
    );
  }
  return trimmed;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractAnchorError(body: unknown): AnchorErrorMetadata | undefined {
  if (!isRecord(body)) {
    return undefined;
  }
  const errorCode = typeof body.error === 'string' ? body.error : undefined;
  const legacyType = typeof body.type === 'string' ? body.type : undefined;
  const code = errorCode ?? legacyType;
  if (!code) {
    return undefined;
  }
  const metadata: AnchorErrorMetadata = { code };
  if (errorCode && legacyType && legacyType !== errorCode) {
    metadata.type = legacyType;
  }
  if (typeof body.status === 'string') {
    metadata.status = body.status;
  }
  if (Array.isArray(body.fields)) {
    metadata.fields = body.fields.map((field) => String(field));
  } else if (isRecord(body.fields)) {
    metadata.fields = body.fields;
  }
  if (typeof body.more_info_url === 'string') {
    metadata.moreInfoUrl = body.more_info_url;
  }
  if (typeof body.eta === 'number' && Number.isFinite(body.eta)) {
    metadata.eta = body.eta;
  }
  if (typeof body.message === 'string') {
    metadata.message = body.message;
  }
  return metadata;
}

function summarizeAnchorError(anchorError: AnchorErrorMetadata): string {
  const parts: string[] = [anchorError.code];
  if (anchorError.type) parts.push(`type=${anchorError.type}`);
  if (anchorError.status) parts.push(`status=${anchorError.status}`);
  if (Array.isArray(anchorError.fields) && anchorError.fields.length > 0) {
    parts.push(`fields=${anchorError.fields.join(',')}`);
  }
  return parts.join(' ');
}

function errorCodeForStatus(status: number): StellarErrorCode {
  if (status === 401 || status === 403) return StellarErrorCode.NOT_AUTHORIZED;
  if (status === 400 || status === 404 || status === 422) return StellarErrorCode.INVALID_INPUT;
  if (status === 429) return StellarErrorCode.RATE_LIMITED;
  if (status === 502 || status === 503) return StellarErrorCode.NETWORK_UNAVAILABLE;
  if (status === 504) return StellarErrorCode.NETWORK_TIMEOUT;
  return StellarErrorCode.UNKNOWN_ERROR;
}

function buildAnchorHttpError(
  status: number,
  body: unknown,
  rawText: string,
  headers: Headers | undefined,
  jwt?: string,
): StellarKitError {
  const anchorError = extractAnchorError(body);
  const code = errorCodeForStatus(status);
  let detail = '';
  if (anchorError) {
    detail = summarizeAnchorError(anchorError);
  } else if (isRecord(body)) {
    if (typeof body.message === 'string') detail = body.message;
    else if (typeof body.detail === 'string') detail = body.detail;
    else if (typeof body.error === 'string') detail = body.error;
  }
  if (!detail && rawText.trim()) {
    detail = rawText.trim().slice(0, 200);
  }
  const message = redact(
    detail
      ? `Anchor request failed (HTTP ${status}): ${detail}`
      : `Anchor request failed (HTTP ${status}).`,
    jwt,
  );
  const meta: StellarKitErrorMeta = {};
  if (anchorError) {
    meta.anchorError = anchorError;
  }
  if (status === 429) {
    const retryAfter = parseRetryAfterMs(headers?.get('retry-after'));
    if (retryAfter !== undefined) meta.retryAfterMs = retryAfter;
    meta.isRetryable = true;
  }
  if (status === 502 || status === 503 || status === 504) {
    meta.isRetryable = true;
  }
  return new StellarKitError(code, message, { status, body: body ?? rawText }, meta);
}

export interface AnchorRequestOptions {
  method: 'GET' | 'POST' | 'PATCH';
  path: string;
  query?: Record<string, string | number | boolean | undefined>;
  json?: unknown;
  form?: Record<string, string | number | boolean | undefined>;
  jwt?: string | undefined;
  fetchImpl?: typeof fetch | undefined;
}

function buildRequestUrl(
  baseUrl: string,
  path: string,
  query?: Record<string, string | number | boolean | undefined>,
): string {
  const normalizedBase = assertHttpsEndpoint(baseUrl, 'Anchor baseUrl');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = new URL(`${normalizedBase}${normalizedPath}`);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) {
        url.searchParams.set(key, String(value));
      }
    }
  }
  return url.toString();
}

/**
 * Performs a typed anchor REST request with HTTPS enforcement, Bearer JWT auth,
 * and structured mapping of anchor error payloads. Tokens are never added to
 * error metadata or messages.
 */
export async function anchorRequest<T>(baseUrl: string, options: AnchorRequestOptions): Promise<T> {
  const url = buildRequestUrl(baseUrl, options.path, options.query);
  const jwt = assertJwt(options.jwt, false);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (jwt) {
    headers.Authorization = `Bearer ${jwt}`;
  }
  let body: BodyInit | undefined;
  if (options.form !== undefined) {
    const form = new URLSearchParams();
    for (const [key, value] of Object.entries(options.form)) {
      if (value !== undefined) form.set(key, String(value));
    }
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
    body = form.toString();
  } else if (options.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.json);
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  if (typeof fetchImpl !== 'function') {
    throw new StellarKitError(
      StellarErrorCode.NETWORK_UNAVAILABLE,
      'Fetch is not available in this runtime.',
    );
  }

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: options.method,
      headers,
      ...(body !== undefined ? { body } : {}),
    });
  } catch (error) {
    const mapped = mapStellarError(error);
    const message = redact(mapped.message, jwt);
    if (message === mapped.message) {
      throw mapped;
    }
    throw new StellarKitError(mapped.code, message, mapped.originalError, {
      isRetryable: mapped.isRetryable,
      ...(mapped.retryAfterMs !== undefined ? { retryAfterMs: mapped.retryAfterMs } : {}),
      suggestedAction: mapped.suggestedAction,
    });
  }

  const rawText = await response.text();
  let parsed: unknown = undefined;
  if (rawText.trim()) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = undefined;
    }
  }

  if (!response.ok) {
    throw buildAnchorHttpError(response.status, parsed, rawText, response.headers, jwt);
  }

  if (!rawText.trim()) {
    return undefined as T;
  }
  if (parsed === undefined) {
    throw new StellarKitError(
      StellarErrorCode.UNKNOWN_ERROR,
      redact(`Anchor returned a non-JSON response (HTTP ${response.status}).`, jwt),
    );
  }
  return parsed as T;
}
