import { StrKey } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { fetchStellarToml } from './toml';

export interface FederationOptions {
  /** Injectable fetch implementation for deterministic tests. */
  fetchFn?: typeof fetch;
  /** Optional AbortSignal to cancel the network requests. */
  signal?: AbortSignal;
  /** Explicitly opt in to plain HTTP endpoints. Defaults to false (HTTPS only). */
  allowHttp?: boolean;
}

export interface FederationRecord {
  accountId: string;
  stellarAddress: string;
  memoType?: string;
  memo?: string;
}

interface RawFederationResponse {
  stellar_address?: unknown;
  account_id?: unknown;
  memo_type?: unknown;
  memo?: unknown;
}

function parseFederationAddress(address: string): { name: string; domain: string } {
  if (typeof address !== 'string') {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'Federation address must be a string.',
    );
  }
  const trimmed = address.trim();
  const parts = trimmed.split('*');
  if (parts.length !== 2) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid Stellar federation address syntax: "${address}". Expected "user*domain.com".`,
    );
  }
  const [name, domain] = parts;
  if (!name || /\s/.test(name) || !domain || /\s/.test(domain) || !domain.includes('.')) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid Stellar federation address syntax: "${address}". Expected "user*domain.com".`,
    );
  }
  return { name, domain };
}

function validateFederationServerUrl(serverUrl: unknown, allowHttp: boolean): URL {
  if (typeof serverUrl !== 'string' || !serverUrl.trim()) {
    throw new StellarKitError(
      StellarErrorCode.UNKNOWN_ERROR,
      'FEDERATION_SERVER is missing from stellar.toml.',
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(serverUrl.trim());
  } catch {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid FEDERATION_SERVER URL in stellar.toml: "${serverUrl}"`,
    );
  }

  if (parsed.protocol === 'http:' && !allowHttp) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Insecure HTTP FEDERATION_SERVER "${serverUrl}" is not allowed. Use HTTPS or pass allowHttp: true.`,
    );
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Unsupported protocol "${parsed.protocol}" for FEDERATION_SERVER "${serverUrl}".`,
    );
  }

  return parsed;
}

async function queryFederationServer(
  domain: string,
  query: string,
  type: 'name' | 'id',
  fallbackAddress: string | undefined,
  options: FederationOptions,
): Promise<FederationRecord> {
  const { fetchFn = fetch, signal, allowHttp = false } = options;

  const toml = await fetchStellarToml(domain, {
    fetchFn,
    ...(signal !== undefined ? { signal } : {}),
    allowHttp,
  });
  const endpoint = validateFederationServerUrl(toml.FEDERATION_SERVER, allowHttp);
  endpoint.searchParams.set('q', query);
  endpoint.searchParams.set('type', type);

  let response: Response;
  try {
    response = await fetchFn(endpoint.toString(), signal !== undefined ? { signal } : undefined);
  } catch (error) {
    throw mapStellarError(error);
  }

  if (!response.ok) {
    throw new StellarKitError(
      StellarErrorCode.UNKNOWN_ERROR,
      `Federation server request failed (HTTP ${response.status}).`,
    );
  }

  let payload: RawFederationResponse;
  try {
    payload = (await response.json()) as RawFederationResponse;
  } catch (error) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'Federation server returned invalid JSON.',
      error,
    );
  }

  if (
    !payload ||
    typeof payload !== 'object' ||
    typeof payload.account_id !== 'string' ||
    !StrKey.isValidEd25519PublicKey(payload.account_id)
  ) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Federation server returned an invalid account_id: "${String(payload?.account_id)}"`,
    );
  }

  const stellarAddress =
    typeof payload.stellar_address === 'string' && payload.stellar_address.trim()
      ? payload.stellar_address.trim()
      : fallbackAddress;

  if (!stellarAddress) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'Federation server response is missing stellar_address.',
    );
  }

  const record: FederationRecord = {
    accountId: payload.account_id,
    stellarAddress,
  };

  if (typeof payload.memo_type === 'string' && payload.memo_type.trim()) {
    record.memoType = payload.memo_type.trim();
  }
  if (payload.memo !== undefined && payload.memo !== null) {
    record.memo = String(payload.memo);
  }

  return record;
}

/**
 * Resolves a human-readable SEP-0002 Stellar federation address (e.g. `alice*stellar.org`)
 * to its underlying Stellar public key and optional memo fields.
 */
export async function resolveFederationAddress(
  address: string,
  options: FederationOptions = {},
): Promise<FederationRecord> {
  const { domain } = parseFederationAddress(address);
  return queryFederationServer(domain, address.trim(), 'name', address.trim(), options);
}

/**
 * Performs a reverse SEP-0002 federation lookup for a Stellar `G...` public key
 * against the federation server advertised by `domain`.
 */
export async function reverseResolveFederation(
  publicKey: string,
  domain: string,
  options: FederationOptions = {},
): Promise<FederationRecord> {
  if (typeof publicKey !== 'string' || !StrKey.isValidEd25519PublicKey(publicKey)) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid Stellar Ed25519 public key: "${String(publicKey)}"`,
    );
  }
  if (typeof domain !== 'string' || !domain.trim()) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'Domain must be a non-empty string for reverse federation lookup.',
    );
  }

  return queryFederationServer(domain.trim(), publicKey, 'id', undefined, options);
}
