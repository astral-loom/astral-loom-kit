import { StrKey, WebAuth } from '@stellar/stellar-sdk';
import { StellarErrorCode, StellarKitError, mapStellarError } from '../errors';
import { NetworkName, getNetwork } from '../network';
import { WalletAdapter } from '../wallets';
import { stripTrailingSlashes } from './domain';
import { fetchStellarToml } from './toml';

export interface Sep10AuthOptions {
  /** Anchor domain hosting `/.well-known/stellar.toml`. */
  domain: string;
  /** Wallet adapter used to identify and sign the SEP-0010 challenge transaction. */
  adapter: WalletAdapter;
  /** Target Stellar network (`mainnet`, `testnet`, `futurenet`). */
  network: NetworkName;
  /** Optional home_domain override (defaults to `domain`). */
  homeDomain?: string;
  /** Optional client_domain for SEP-0010 client attribution. */
  clientDomain?: string;
  /** Optional WEB_AUTH_ENDPOINT override (skips stellar.toml lookup if `signingKey` is also provided). */
  webAuthEndpoint?: string;
  /** Optional SIGNING_KEY override (skips stellar.toml lookup if `webAuthEndpoint` is also provided). */
  signingKey?: string;
  /** Injectable fetch implementation for deterministic tests. */
  fetchFn?: typeof fetch;
  /** Optional AbortSignal to cancel network requests. */
  signal?: AbortSignal;
  /** Explicitly opt in to plain HTTP endpoints. Defaults to false (HTTPS only). */
  allowHttp?: boolean;
}

export interface Sep10JwtClaims {
  sub?: string;
  iss?: string;
  iat?: number;
  exp?: number;
  [key: string]: unknown;
}

export interface Sep10AuthResult {
  token: string;
  claims: Sep10JwtClaims;
  expiresAt: Date | null;
}

function normalizeDomainHost(domain: string): string {
  const trimmed = stripTrailingSlashes(domain.trim());
  if (!trimmed) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'Domain must be a non-empty string.',
    );
  }
  const hasScheme = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed);
  try {
    const parsed = new URL(hasScheme ? trimmed : `https://${trimmed}`);
    return parsed.host;
  } catch {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid domain for SEP-0010 authentication: "${domain}"`,
    );
  }
}

function validateEndpointUrl(endpoint: string, allowHttp: boolean): URL {
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Invalid WEB_AUTH_ENDPOINT URL: "${endpoint}"`,
    );
  }
  if (parsed.protocol === 'http:' && !allowHttp) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Insecure HTTP WEB_AUTH_ENDPOINT "${endpoint}" is not allowed. Use HTTPS or pass allowHttp: true.`,
    );
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      `Unsupported protocol "${parsed.protocol}" for WEB_AUTH_ENDPOINT "${endpoint}".`,
    );
  }
  return parsed;
}

function decodeBase64Url(segment: string): string {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const base64 = normalized + padding;

  if (typeof Buffer !== 'undefined') {
    return Buffer.from(base64, 'base64').toString('utf8');
  }
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder().decode(bytes);
  }
  throw new StellarKitError(
    StellarErrorCode.UNKNOWN_ERROR,
    'No base64 decoder available in this runtime.',
  );
}

/**
 * Safely decodes the payload claims (`sub`, `iss`, `iat`, `exp`, etc.) of a JWT
 * without requiring external JWT libraries.
 */
export function decodeJwtPayload(token: string): Sep10JwtClaims {
  if (typeof token !== 'string' || !token.trim()) {
    throw new StellarKitError(
      StellarErrorCode.BAD_AUTH,
      'SEP-0010 server returned an empty JWT token.',
    );
  }

  const parts = token.trim().split('.');
  if (parts.length !== 3 || !parts[1]) {
    throw new StellarKitError(
      StellarErrorCode.BAD_AUTH,
      'SEP-0010 server returned a malformed JWT token.',
    );
  }

  let parsed: unknown;
  try {
    const json = decodeBase64Url(parts[1]);
    parsed = JSON.parse(json);
  } catch (error) {
    throw new StellarKitError(
      StellarErrorCode.BAD_AUTH,
      'Failed to decode SEP-0010 JWT payload.',
      error,
    );
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new StellarKitError(
      StellarErrorCode.BAD_AUTH,
      'SEP-0010 JWT payload must be a JSON object.',
    );
  }

  return parsed as Sep10JwtClaims;
}

async function extractHttpErrorDetail(response: Response): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return response.statusText || `HTTP ${response.status}`;
    try {
      const json = JSON.parse(text) as { error?: unknown; detail?: unknown; message?: unknown };
      if (typeof json.error === 'string' && json.error) return json.error;
      if (typeof json.detail === 'string' && json.detail) return json.detail;
      if (typeof json.message === 'string' && json.message) return json.message;
    } catch {
      // Not JSON; fall back to raw text
    }
    return text;
  } catch {
    return response.statusText || `HTTP ${response.status}`;
  }
}

/**
 * Performs a strict SEP-0010 Web Authentication handshake using any `WalletAdapter`:
 * 1. Discovers `WEB_AUTH_ENDPOINT` and `SIGNING_KEY` from `stellar.toml` (unless overridden).
 * 2. Requests a challenge transaction from the anchor.
 * 3. Strictly verifies the challenge via `Utils.readChallengeTx()` BEFORE prompting wallet signing.
 * 4. Signs the verified challenge via `adapter.signTransaction()`.
 * 5. Submits the signed challenge and returns the decoded JWT `{ token, claims, expiresAt }`.
 */
export async function authenticateSep10(options: Sep10AuthOptions): Promise<Sep10AuthResult> {
  const {
    domain,
    adapter,
    network,
    homeDomain,
    clientDomain,
    fetchFn = fetch,
    signal,
    allowHttp = false,
  } = options;

  const networkConfig = getNetwork(network);
  const resolvedHomeDomain = homeDomain
    ? normalizeDomainHost(homeDomain)
    : normalizeDomainHost(domain);

  let webAuthEndpoint = options.webAuthEndpoint;
  let signingKey = options.signingKey;

  if (!webAuthEndpoint || !signingKey) {
    const toml = await fetchStellarToml(domain, {
      fetchFn,
      ...(signal !== undefined ? { signal } : {}),
      allowHttp,
    });
    webAuthEndpoint = webAuthEndpoint ?? toml.WEB_AUTH_ENDPOINT;
    signingKey = signingKey ?? toml.SIGNING_KEY;
  }

  if (!webAuthEndpoint) {
    throw new StellarKitError(
      StellarErrorCode.UNKNOWN_ERROR,
      'WEB_AUTH_ENDPOINT is missing from stellar.toml and was not provided in options.',
    );
  }
  if (!signingKey || !StrKey.isValidEd25519PublicKey(signingKey)) {
    throw new StellarKitError(
      StellarErrorCode.BAD_AUTH,
      `Invalid or missing anchor SIGNING_KEY: "${String(signingKey)}"`,
    );
  }

  const endpointUrl = validateEndpointUrl(webAuthEndpoint, allowHttp);
  const webAuthDomain = endpointUrl.host;

  // 1. Obtain client public key from wallet adapter
  let clientAccount: string;
  try {
    const existing = await adapter.getPublicKey();
    clientAccount = existing ?? (await adapter.connect());
  } catch (error) {
    throw mapStellarError(error);
  }

  if (!clientAccount || !StrKey.isValidEd25519PublicKey(clientAccount)) {
    throw new StellarKitError(
      StellarErrorCode.BAD_AUTH,
      `Wallet adapter returned an invalid Stellar public key: "${String(clientAccount)}"`,
    );
  }

  // 2. Request challenge transaction
  const challengeUrl = new URL(endpointUrl.toString());
  challengeUrl.searchParams.set('account', clientAccount);
  if (homeDomain) {
    challengeUrl.searchParams.set('home_domain', resolvedHomeDomain);
  }
  if (clientDomain) {
    challengeUrl.searchParams.set('client_domain', normalizeDomainHost(clientDomain));
  }

  let challengeResponse: Response;
  try {
    challengeResponse = await fetchFn(
      challengeUrl.toString(),
      signal !== undefined ? { signal } : undefined,
    );
  } catch (error) {
    throw mapStellarError(error);
  }

  if (!challengeResponse.ok) {
    const detail = await extractHttpErrorDetail(challengeResponse);
    throw mapStellarError(
      new Error(`SEP-0010 challenge request failed (${challengeResponse.status}): ${detail}`),
    );
  }

  let challengeBody: { transaction?: unknown; network_passphrase?: unknown };
  try {
    challengeBody = (await challengeResponse.json()) as {
      transaction?: unknown;
      network_passphrase?: unknown;
    };
  } catch (error) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'SEP-0010 challenge endpoint returned invalid JSON.',
      error,
    );
  }

  if (typeof challengeBody?.transaction !== 'string' || !challengeBody.transaction) {
    throw new StellarKitError(
      StellarErrorCode.TRANSACTION_MALFORMED,
      'SEP-0010 challenge response is missing the transaction XDR.',
    );
  }

  if (
    typeof challengeBody.network_passphrase === 'string' &&
    challengeBody.network_passphrase !== networkConfig.networkPassphrase
  ) {
    throw new StellarKitError(
      StellarErrorCode.BAD_AUTH,
      `SEP-0010 challenge network passphrase mismatch: expected "${networkConfig.networkPassphrase}", received "${challengeBody.network_passphrase}".`,
    );
  }

  // 3. Strictly verify challenge transaction BEFORE prompting wallet signing
  let verifiedChallenge: ReturnType<typeof WebAuth.readChallengeTx>;
  try {
    verifiedChallenge = WebAuth.readChallengeTx(
      challengeBody.transaction,
      signingKey,
      networkConfig.networkPassphrase,
      resolvedHomeDomain,
      webAuthDomain,
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    const lower = msg.toLowerCase();
    const code =
      lower.includes('expired') || lower.includes('timebound')
        ? StellarErrorCode.TX_EXPIRED
        : StellarErrorCode.BAD_AUTH;
    throw new StellarKitError(code, `Invalid SEP-0010 challenge transaction: ${msg}`, error);
  }

  if (verifiedChallenge.clientAccountID !== clientAccount) {
    throw new StellarKitError(
      StellarErrorCode.BAD_AUTH,
      `SEP-0010 challenge client account mismatch: expected "${clientAccount}", received "${verifiedChallenge.clientAccountID}".`,
    );
  }

  // 4. Sign verified challenge via wallet adapter
  let signedXdr: string;
  try {
    signedXdr = await adapter.signTransaction(verifiedChallenge.tx, network);
  } catch (error) {
    throw mapStellarError(error);
  }

  // 5. Submit signed challenge to obtain JWT
  let tokenResponse: Response;
  try {
    tokenResponse = await fetchFn(endpointUrl.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ transaction: signedXdr }),
      ...(signal !== undefined ? { signal } : {}),
    });
  } catch (error) {
    throw mapStellarError(error);
  }

  if (!tokenResponse.ok) {
    const detail = await extractHttpErrorDetail(tokenResponse);
    throw mapStellarError(
      new Error(`SEP-0010 token request failed (${tokenResponse.status}): ${detail}`),
    );
  }

  let tokenBody: { token?: unknown };
  try {
    tokenBody = (await tokenResponse.json()) as { token?: unknown };
  } catch (error) {
    throw new StellarKitError(
      StellarErrorCode.BAD_AUTH,
      'SEP-0010 token endpoint returned invalid JSON.',
      error,
    );
  }

  if (typeof tokenBody?.token !== 'string' || !tokenBody.token) {
    throw new StellarKitError(
      StellarErrorCode.BAD_AUTH,
      'SEP-0010 token response is missing the JWT token.',
    );
  }

  const claims = decodeJwtPayload(tokenBody.token);
  const expiresAt = typeof claims.exp === 'number' ? new Date(claims.exp * 1000) : null;

  return {
    token: tokenBody.token,
    claims,
    expiresAt,
  };
}
