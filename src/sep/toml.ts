import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { systemClock, type Clock } from '../utils/clock';
import { stripTrailingSlashes } from './domain';

export const DEFAULT_TOML_MAX_BYTES = 100 * 1024; // 100 KB per SEP-0001
export const DEFAULT_TOML_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const KEY_PATTERN = /^[A-Za-z0-9_-]+$/;

export interface FetchStellarTomlOptions {
  /** Explicitly opt in to plain HTTP. Defaults to false (HTTPS only). */
  allowHttp?: boolean;
  /** Cache TTL in milliseconds. Set to 0 to bypass caching. Defaults to 300000 (5 min). */
  cacheTtlMs?: number;
  /** Maximum response body size in bytes. Defaults to 102400 (100 KB). */
  maxBytes?: number;
  /** Injectable fetch implementation for testing or custom transports. */
  fetchFn?: typeof fetch;
  /** Optional clock for deterministic cache expiry. Defaults to the system clock. */
  clock?: Clock;
  /** Optional AbortSignal to cancel the network request. */
  signal?: AbortSignal | undefined;
}

export interface StellarTomlCurrency {
  code?: string;
  code_template?: string;
  issuer?: string;
  status?: string;
  display_decimals?: number;
  name?: string;
  desc?: string;
  conditions?: string;
  image?: string;
  fixed_number?: number;
  max_number?: number;
  is_asset_anchored?: boolean;
  anchor_asset_type?: string;
  anchor_asset?: string;
  redemption_instructions?: string;
  collateral_addresses?: string[];
  collateral_address_messages?: string[];
  collateral_address_signatures?: string[];
  regulated?: boolean;
  approval_server?: string;
  approval_criteria?: string;
  [key: string]: unknown;
}

export interface StellarToml {
  VERSION?: string;
  NETWORK_PASSPHRASE?: string;
  FEDERATION_SERVER?: string;
  AUTH_SERVER?: string;
  TRANSFER_SERVER?: string;
  TRANSFER_SERVER_SEP0024?: string;
  KYC_SERVER?: string;
  WEB_AUTH_ENDPOINT?: string;
  SIGNING_KEY?: string;
  HORIZON_URL?: string;
  ACCOUNTS?: string[];
  URI_REQUEST_SIGNING_KEY?: string;
  DIRECT_PAYMENT_SERVER?: string;
  ANCHOR_QUOTE_SERVER?: string;
  DOCUMENTATION?: Record<string, unknown>;
  CURRENCIES?: StellarTomlCurrency[];
  PRINCIPALS?: Record<string, unknown>[];
  VALIDATORS?: Record<string, unknown>[];
  [key: string]: unknown;
}

interface CacheEntry {
  data: StellarToml;
  expiresAt: number;
}

const tomlCache = new Map<string, CacheEntry>();

/** Clears the in-memory SEP-0001 stellar.toml cache. */
export function clearStellarTomlCache(): void {
  tomlCache.clear();
}

function assertSafeKey(key: string): void {
  if (!key || FORBIDDEN_KEYS.has(key)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Forbidden or invalid TOML key: "${key}"`,
    );
  }
  if (!KEY_PATTERN.test(key)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Malformed TOML key: "${key}"`,
    );
  }
}

function createSafeRecord(): Record<string, unknown> {
  return Object.create(null) as Record<string, unknown>;
}

function stripInlineComment(line: string): string {
  let inDouble = false;
  let inSingle = false;
  let escaped = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inDouble) {
      if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (inSingle) {
      if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (ch === '"') {
      inDouble = true;
    } else if (ch === "'") {
      inSingle = true;
    } else if (ch === '#') {
      return line.slice(0, i);
    }
  }
  return line;
}

function unescapeBasicString(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    i++;
    if (i >= raw.length) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        'Malformed TOML: trailing backslash in string.',
      );
    }
    const esc = raw[i];
    switch (esc) {
      case '"':
        out += '"';
        break;
      case '\\':
        out += '\\';
        break;
      case 'n':
        out += '\n';
        break;
      case 'r':
        out += '\r';
        break;
      case 't':
        out += '\t';
        break;
      case 'b':
        out += '\b';
        break;
      case 'f':
        out += '\f';
        break;
      default:
        throw new StellarKitError(
          StellarErrorCode.TRANSACTION_MALFORMED,
          `Malformed TOML: unsupported escape sequence "\\${esc}".`,
        );
    }
  }
  return out;
}

function parseBasicStringToken(raw: string): string {
  // Verify no unescaped quote inside
  let escaped = false;
  for (let i = 1; i < raw.length - 1; i++) {
    const ch = raw[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
    } else if (ch === '"') {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        'Malformed TOML: unescaped quote in string.',
      );
    }
  }
  if (escaped) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'Malformed TOML: unclosed string literal.',
    );
  }
  return unescapeBasicString(raw.slice(1, -1));
}

function parsePrimitiveValue(rawValue: string): unknown {
  const val = rawValue.trim();
  if (!val) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'Malformed TOML: empty value.',
    );
  }

  if (val.startsWith('"""')) {
    if (!val.endsWith('"""') || val.length < 6) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        'Malformed TOML: unclosed multiline basic string.',
      );
    }
    let inner = val.slice(3, -3);
    if (inner.startsWith('\n')) inner = inner.slice(1);
    else if (inner.startsWith('\r\n')) inner = inner.slice(2);
    return unescapeBasicString(inner);
  }

  if (val.startsWith("'''")) {
    if (!val.endsWith("'''") || val.length < 6) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        'Malformed TOML: unclosed multiline literal string.',
      );
    }
    let inner = val.slice(3, -3);
    if (inner.startsWith('\n')) inner = inner.slice(1);
    else if (inner.startsWith('\r\n')) inner = inner.slice(2);
    return inner;
  }

  if (val.startsWith('"')) {
    if (val.length < 2 || !val.endsWith('"')) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        'Malformed TOML: unclosed basic string.',
      );
    }
    return parseBasicStringToken(val);
  }

  if (val.startsWith("'")) {
    if (val.length < 2 || !val.endsWith("'")) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        'Malformed TOML: unclosed literal string.',
      );
    }
    const inner = val.slice(1, -1);
    if (inner.includes("'")) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        'Malformed TOML: unescaped single quote in literal string.',
      );
    }
    return inner;
  }

  if (val === 'true') return true;
  if (val === 'false') return false;

  if (/^[+-]?\d[\d_]*(\.\d[\d_]*)?$/.test(val)) {
    const cleaned = val.replace(/_/g, '');
    const num = Number(cleaned);
    if (!Number.isNaN(num)) {
      return num;
    }
  }

  throw new StellarKitError(
    StellarErrorCode.TRANSACTION_MALFORMED,
    `Malformed TOML: unsupported value "${val}".`,
  );
}

function parseArrayValue(rawArray: string): unknown[] {
  const trimmed = rawArray.trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'Malformed TOML: unclosed array.',
    );
  }

  const inner = trimmed.slice(1, -1).trim();
  if (!inner) return [];

  const items: unknown[] = [];
  let current = '';
  let inDouble = false;
  let inSingle = false;
  let escaped = false;
  let depth = 0;

  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (escaped) {
      current += ch;
      escaped = false;
      continue;
    }
    if (inDouble) {
      current += ch;
      if (ch === '\\') escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      current += ch;
      if (ch === "'") inSingle = false;
      continue;
    }
    if (ch === '#') {
      while (i < inner.length && inner[i] !== '\n') i++;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      current += ch;
    } else if (ch === "'") {
      inSingle = true;
      current += ch;
    } else if (ch === '[') {
      depth++;
      current += ch;
    } else if (ch === ']') {
      depth--;
      current += ch;
    } else if (ch === ',' && depth === 0) {
      const piece = current.trim();
      if (piece) {
        items.push(piece.startsWith('[') ? parseArrayValue(piece) : parsePrimitiveValue(piece));
      }
      current = '';
    } else {
      current += ch;
    }
  }

  if (inDouble || inSingle || depth !== 0) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'Malformed TOML: unclosed string or nested array inside array.',
    );
  }

  const last = current.trim();
  if (last) {
    items.push(last.startsWith('[') ? parseArrayValue(last) : parsePrimitiveValue(last));
  }

  return items;
}

function countUnquotedBrackets(text: string): number {
  let depth = 0;
  let inDouble = false;
  let inSingle = false;
  let escaped = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (inDouble) {
      if (ch === '\\') escaped = true;
      else if (ch === '"') inDouble = false;
      continue;
    }
    if (inSingle) {
      if (ch === "'") inSingle = false;
      continue;
    }
    if (ch === '#') break;
    if (ch === '"') inDouble = true;
    else if (ch === "'") inSingle = true;
    else if (ch === '[') depth++;
    else if (ch === ']') depth--;
  }
  return depth;
}

/**
 * Zero-dependency SEP-0001 TOML parser subset covering top-level key-values,
 * arrays, standard tables, and `[[CURRENCIES]]` / `[[PRINCIPALS]]` / `[[VALIDATORS]]`
 * array-of-tables while rejecting prototype-polluting keys.
 */
export function parseStellarToml(raw: string): StellarToml {
  const root = createSafeRecord();
  let currentTable: Record<string, unknown> = root;
  const lines = raw.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line === undefined) continue;
    const cleaned = stripInlineComment(line).trim();
    if (!cleaned) continue;

    // Array of tables: [[CURRENCIES]]
    if (cleaned.startsWith('[[')) {
      if (!cleaned.endsWith(']]')) {
        throw new StellarKitError(
          StellarErrorCode.TRANSACTION_MALFORMED,
          `Malformed TOML array-of-tables header at line ${i + 1}: "${cleaned}"`,
        );
      }
      const tableName = cleaned.slice(2, -2).trim();
      assertSafeKey(tableName);

      let arr = root[tableName];
      if (arr === undefined) {
        arr = [];
        root[tableName] = arr;
      } else if (!Array.isArray(arr)) {
        throw new StellarKitError(
          StellarErrorCode.TRANSACTION_MALFORMED,
          `Malformed TOML: "${tableName}" cannot be redefined as an array of tables.`,
        );
      }
      const entry = createSafeRecord();
      (arr as Record<string, unknown>[]).push(entry);
      currentTable = entry;
      continue;
    }

    // Standard table: [DOCUMENTATION]
    if (cleaned.startsWith('[')) {
      if (!cleaned.endsWith(']')) {
        throw new StellarKitError(
          StellarErrorCode.TRANSACTION_MALFORMED,
          `Malformed TOML table header at line ${i + 1}: "${cleaned}"`,
        );
      }
      const tableName = cleaned.slice(1, -1).trim();
      assertSafeKey(tableName);

      if (root[tableName] === undefined) {
        root[tableName] = createSafeRecord();
      } else if (
        typeof root[tableName] !== 'object' ||
        root[tableName] === null ||
        Array.isArray(root[tableName])
      ) {
        throw new StellarKitError(
          StellarErrorCode.TRANSACTION_MALFORMED,
          `Malformed TOML: "${tableName}" cannot be redefined as a table.`,
        );
      }
      currentTable = root[tableName] as Record<string, unknown>;
      continue;
    }

    // Key = Value
    const eqIndex = cleaned.indexOf('=');
    if (eqIndex === -1) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_MALFORMED,
        `Malformed TOML at line ${i + 1}: missing "=" assignment.`,
      );
    }

    const key = cleaned.slice(0, eqIndex).trim();
    assertSafeKey(key);

    let valueStr = cleaned.slice(eqIndex + 1).trim();

    // Handle multiline arrays
    if (valueStr.startsWith('[')) {
      let depth = countUnquotedBrackets(valueStr);
      while (depth > 0 && i + 1 < lines.length) {
        i++;
        const nextLine = stripInlineComment(lines[i] ?? '');
        valueStr += '\n' + nextLine;
        depth += countUnquotedBrackets(nextLine);
      }
      if (depth !== 0) {
        throw new StellarKitError(
          StellarErrorCode.TRANSACTION_MALFORMED,
          `Malformed TOML: unclosed array for key "${key}".`,
        );
      }
      currentTable[key] = parseArrayValue(valueStr);
      continue;
    }

    // Handle multiline basic/literal strings
    if (
      (valueStr.startsWith('"""') && (valueStr.length < 6 || !valueStr.endsWith('"""'))) ||
      (valueStr.startsWith("'''") && (valueStr.length < 6 || !valueStr.endsWith("'''")))
    ) {
      const delimiter = valueStr.slice(0, 3);
      // Re-read raw line from after '=' so comments inside multiline strings are preserved
      const rawLine = lines[i] ?? '';
      const rawEqIdx = rawLine.indexOf('=');
      let mlValue = rawLine.slice(rawEqIdx + 1).trimStart();
      let closed = mlValue.length >= 6 && mlValue.endsWith(delimiter);
      while (!closed && i + 1 < lines.length) {
        i++;
        mlValue += '\n' + (lines[i] ?? '');
        const endIdx = mlValue.indexOf(delimiter, 3);
        if (endIdx !== -1) {
          mlValue = mlValue.slice(0, endIdx + 3);
          closed = true;
        }
      }
      if (!closed) {
        throw new StellarKitError(
          StellarErrorCode.TRANSACTION_MALFORMED,
          `Malformed TOML: unclosed multiline string for key "${key}".`,
        );
      }
      currentTable[key] = parsePrimitiveValue(mlValue);
      continue;
    }

    currentTable[key] = parsePrimitiveValue(valueStr);
  }

  return root as StellarToml;
}

function buildTomlUrl(domain: string, allowHttp: boolean): string {
  const trimmed = stripTrailingSlashes(domain.trim());
  if (!trimmed) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'Domain must be a non-empty string.',
    );
  }

  const hasScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed);
  const candidate = hasScheme ? trimmed : `${allowHttp ? 'http' : 'https'}://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid domain for stellar.toml: "${domain}"`,
    );
  }

  if (parsed.protocol === 'http:' && !allowHttp) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Insecure HTTP scheme is not allowed for "${domain}". Use HTTPS or pass allowHttp: true explicitly.`,
    );
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Unsupported protocol "${parsed.protocol}" for stellar.toml domain "${domain}".`,
    );
  }

  if (
    parsed.username ||
    parsed.password ||
    (parsed.pathname && parsed.pathname !== '/') ||
    parsed.search ||
    parsed.hash
  ) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Domain must not include credentials, paths, or query parameters: "${domain}"`,
    );
  }

  return `${parsed.protocol}//${parsed.host}/.well-known/stellar.toml`;
}

/**
 * Fetches and parses `https://<domain>/.well-known/stellar.toml` per SEP-0001,
 * enforcing HTTPS by default, a 100 KB response size cap, prototype-pollution guards,
 * and an in-memory TTL cache.
 */
export async function fetchStellarToml(
  domain: string,
  options: FetchStellarTomlOptions = {},
): Promise<StellarToml> {
  const {
    allowHttp = false,
    cacheTtlMs = DEFAULT_TOML_CACHE_TTL_MS,
    maxBytes = DEFAULT_TOML_MAX_BYTES,
    fetchFn = fetch,
    clock = systemClock,
    signal,
  } = options;

  const url = buildTomlUrl(domain, allowHttp);
  const now = clock.now();

  if (cacheTtlMs > 0) {
    const cached = tomlCache.get(url);
    if (cached && cached.expiresAt > now) {
      return cached.data;
    }
    if (cached) {
      tomlCache.delete(url);
    }
  }

  let response: Response;
  try {
    response = await fetchFn(url, { signal: signal ?? null });
  } catch (error) {
    throw mapStellarError(error);
  }

  if (!response.ok) {
    throw new StellarKitError(
      StellarErrorCode.UNKNOWN_ERROR,
      `Failed to fetch stellar.toml from ${url} (HTTP ${response.status}).`,
    );
  }

  const contentLengthHeader = response.headers?.get?.('content-length');
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (!Number.isNaN(declaredBytes) && declaredBytes > maxBytes) {
      throw new StellarKitError(
        StellarErrorCode.TRANSACTION_TOO_LARGE,
        `stellar.toml exceeds maximum allowed size of ${maxBytes} bytes.`,
      );
    }
  }

  let rawText: string;
  try {
    rawText = await response.text();
  } catch (error) {
    throw mapStellarError(error);
  }

  const byteLength = new TextEncoder().encode(rawText).byteLength;
  if (byteLength > maxBytes) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_TOO_LARGE,
      `stellar.toml response size (${byteLength} bytes) exceeds maximum allowed size of ${maxBytes} bytes.`,
    );
  }

  const parsed = parseStellarToml(rawText);

  if (cacheTtlMs > 0) {
    tomlCache.set(url, {
      data: parsed,
      expiresAt: clock.now() + cacheTtlMs,
    });
  }

  return parsed;
}

/**
 * Looks up a currency entry inside a parsed SEP-0001 `StellarToml` by asset `code`
 * and optional `issuer` public key.
 */
export function findCurrencyInToml(
  toml: StellarToml,
  code: string,
  issuer?: string,
): StellarTomlCurrency | undefined {
  if (!Array.isArray(toml.CURRENCIES)) {
    return undefined;
  }

  return toml.CURRENCIES.find((currency) => {
    if (currency.code !== code) return false;
    if (issuer !== undefined) {
      return currency.issuer === issuer;
    }
    return true;
  });
}
