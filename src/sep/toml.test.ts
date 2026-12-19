import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  fetchStellarToml,
  findCurrencyInToml,
  parseStellarToml,
  clearStellarTomlCache,
  DEFAULT_TOML_MAX_BYTES,
} from './toml';
import { StellarErrorCode, StellarKitError } from '../errors';

const SAMPLE_TOML = `
# Sample SEP-0001 stellar.toml
VERSION = "2.2.0"
NETWORK_PASSPHRASE = "Test SDF Network ; September 2015"
FEDERATION_SERVER = "https://anchor.example.com/federation"
WEB_AUTH_ENDPOINT = "https://anchor.example.com/auth"
SIGNING_KEY = "GBWMCCC3NHSKLAOJDBKKYW7SSH2PFTTNVFKWSGLWGDLEBKLOVP5JLBBP"

ACCOUNTS = [
  "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF",
  "GBWMCCC3NHSKLAOJDBKKYW7SSH2PFTTNVFKWSGLWGDLEBKLOVP5JLBBP", # inline comment
]

[DOCUMENTATION]
ORG_NAME = "Example Anchor"
ORG_URL = "https://anchor.example.com"

[[CURRENCIES]]
code = "USDC"
issuer = "GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN"
display_decimals = 2
is_asset_anchored = true
desc = "USD Coin"

[[CURRENCIES]]
code = "EURC"
issuer = "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2"
display_decimals = 2

[[PRINCIPALS]]
name = "Alice"
email = "alice@anchor.example.com"

[[VALIDATORS]]
ALIAS = "validator-1"
PUBLIC_KEY = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF"
`;

function mockResponse(body: string, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(body, { status, headers });
}

describe('SEP-0001 stellar.toml resolver', () => {
  beforeEach(() => {
    clearStellarTomlCache();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('parses real-world SEP-0001 stellar.toml accurately and supports findCurrencyInToml', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(mockResponse(SAMPLE_TOML));

    const toml = await fetchStellarToml('anchor.example.com', { fetchFn });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledWith(
      'https://anchor.example.com/.well-known/stellar.toml',
      expect.objectContaining({ signal: undefined }),
    );
    expect(toml.VERSION).toBe('2.2.0');
    expect(toml.FEDERATION_SERVER).toBe('https://anchor.example.com/federation');
    expect(toml.ACCOUNTS).toEqual([
      'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF',
      'GBWMCCC3NHSKLAOJDBKKYW7SSH2PFTTNVFKWSGLWGDLEBKLOVP5JLBBP',
    ]);
    expect(toml.DOCUMENTATION?.ORG_NAME).toBe('Example Anchor');
    expect(toml.CURRENCIES).toHaveLength(2);
    expect(toml.PRINCIPALS?.[0]?.name).toBe('Alice');
    expect(toml.VALIDATORS?.[0]?.ALIAS).toBe('validator-1');

    const usdc = findCurrencyInToml(
      toml,
      'USDC',
      'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
    );
    expect(usdc?.desc).toBe('USD Coin');
    expect(usdc?.display_decimals).toBe(2);
    expect(usdc?.is_asset_anchored).toBe(true);

    expect(findCurrencyInToml(toml, 'USDC', 'GWRONG')).toBeUndefined();
    expect(findCurrencyInToml(toml, 'EURC')?.code).toBe('EURC');
    expect(findCurrencyInToml(toml, 'MISSING')).toBeUndefined();
  });

  it('caches responses and respects TTL expiration', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => mockResponse('VERSION = "2.0.0"\n'));

    await fetchStellarToml('cache.example.com', { fetchFn, cacheTtlMs: 10_000 });
    await fetchStellarToml('cache.example.com', { fetchFn, cacheTtlMs: 10_000 });
    expect(fetchFn).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(10_001);
    await fetchStellarToml('cache.example.com', { fetchFn, cacheTtlMs: 10_000 });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('uses an injected Clock for deterministic cache expiry', async () => {
    let currentTime = 1_000;
    const clock = { now: () => currentTime };
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => mockResponse('VERSION = "2.0.0"\n'));

    await fetchStellarToml('clock-cache.example.com', {
      fetchFn,
      cacheTtlMs: 500,
      clock,
    });
    await fetchStellarToml('clock-cache.example.com', {
      fetchFn,
      cacheTtlMs: 500,
      clock,
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);

    currentTime = 1_500;
    await fetchStellarToml('clock-cache.example.com', {
      fetchFn,
      cacheTtlMs: 500,
      clock,
    });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('enforces HTTPS by default and allows HTTP only when allowHttp is true', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(mockResponse('VERSION = "2.0.0"\n'));

    await expect(fetchStellarToml('http://insecure.example.com', { fetchFn })).rejects.toThrow(
      StellarKitError,
    );
    expect(fetchFn).not.toHaveBeenCalled();

    const result = await fetchStellarToml('http://localhost:8000', {
      allowHttp: true,
      fetchFn,
    });
    expect(result.VERSION).toBe('2.0.0');
    expect(fetchFn).toHaveBeenCalledWith(
      'http://localhost:8000/.well-known/stellar.toml',
      expect.anything(),
    );
  });

  it('enforces 100 KB size cap via Content-Length and actual body size', async () => {
    const oversizedHeaderFetch = vi.fn<typeof fetch>().mockResolvedValue(
      mockResponse('VERSION = "2.0.0"', 200, {
        'content-length': String(DEFAULT_TOML_MAX_BYTES + 1),
      }),
    );

    await expect(
      fetchStellarToml('big-header.example.com', { fetchFn: oversizedHeaderFetch }),
    ).rejects.toMatchObject({
      code: StellarErrorCode.TRANSACTION_TOO_LARGE,
    });

    const oversizedBody = `VERSION = "${'a'.repeat(DEFAULT_TOML_MAX_BYTES)}"`;
    const oversizedBodyFetch = vi.fn<typeof fetch>().mockResolvedValue(mockResponse(oversizedBody));

    await expect(
      fetchStellarToml('big-body.example.com', { fetchFn: oversizedBodyFetch }),
    ).rejects.toMatchObject({
      code: StellarErrorCode.TRANSACTION_TOO_LARGE,
    });
  });

  it('rejects prototype-polluting keys and malformed TOML', () => {
    expect(() => parseStellarToml('__proto__ = "polluted"')).toThrow(StellarKitError);
    expect(() => parseStellarToml('constructor = "polluted"')).toThrow(StellarKitError);
    expect(() => parseStellarToml('prototype = "polluted"')).toThrow(StellarKitError);
    expect(() => parseStellarToml('[[__proto__]]\nfoo = "bar"')).toThrow(StellarKitError);
    expect(() => parseStellarToml('MISSING_EQUALS_SIGN')).toThrow(StellarKitError);
    expect(() => parseStellarToml('VERSION = "unclosed')).toThrow(StellarKitError);
    expect(() => parseStellarToml('ACCOUNTS = ["a", "b"')).toThrow(StellarKitError);
  });

  it('maps HTTP failures and network errors to StellarKitError', async () => {
    const notFoundFetch = vi.fn<typeof fetch>().mockResolvedValue(mockResponse('Not Found', 404));
    await expect(
      fetchStellarToml('missing.example.com', { fetchFn: notFoundFetch }),
    ).rejects.toThrow(StellarKitError);

    const networkErrorFetch = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error('network unreachable'));
    await expect(
      fetchStellarToml('down.example.com', { fetchFn: networkErrorFetch }),
    ).rejects.toThrow(StellarKitError);
  });
});
