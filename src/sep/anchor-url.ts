import { StellarErrorCode, StellarKitError } from '../errors';

// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_REGEX = /[\x00-\x1F\x7F]/;

/**
 * Validates and normalizes an anchor endpoint. Only HTTPS URLs without embedded
 * credentials are accepted.
 */
export function assertHttpsEndpoint(raw: string, label = 'Anchor endpoint'): string {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, `${label} must be a non-empty URL.`);
  }
  const trimmed = raw.trim();
  if (CONTROL_CHAR_REGEX.test(trimmed)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${label} must not contain control characters.`,
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new StellarKitError(StellarErrorCode.INVALID_INPUT, `Invalid ${label}: "${trimmed}".`);
  }
  if (parsed.protocol !== 'https:') {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${label} must use HTTPS. Received protocol "${parsed.protocol}".`,
    );
  }
  if (parsed.username || parsed.password) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${label} must not contain embedded credentials.`,
    );
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
}

/**
 * Normalizes an anchor domain and enforces HTTPS. Accepts `anchor.example` or
 * `https://anchor.example`; rejects plain HTTP, paths, queries, and fragments.
 */
export function normalizeAnchorDomain(domain: string): string {
  if (typeof domain !== 'string' || !domain.trim()) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'Anchor domain must be a non-empty string.',
    );
  }
  const trimmed = domain.trim();
  if (CONTROL_CHAR_REGEX.test(trimmed) || /\s/.test(trimmed)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'Anchor domain must not contain whitespace or control characters.',
    );
  }
  const candidate = trimmed.includes('://') ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `Invalid anchor domain: "${trimmed}".`,
    );
  }
  if (parsed.protocol !== 'https:') {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'Anchor domain must use HTTPS. Plain HTTP is not allowed.',
    );
  }
  if (parsed.username || parsed.password) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'Anchor domain must not contain embedded credentials.',
    );
  }
  if (parsed.pathname !== '/' || parsed.search || parsed.hash) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'Anchor domain must not include a path, query, or fragment.',
    );
  }
  return parsed.host;
}
