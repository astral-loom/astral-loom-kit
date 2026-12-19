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
    expect(fetchFn).toHaveBeenCalledWith('https://anchor.example.com/.well-known/stellar.toml', {
      signal: null,
    });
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
    expect(fetchFn).toHaveBeenCalledWith('http://localhost:8000/.well-known/stellar.toml', {
      signal: null,
    });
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

  it('parses quoted strings, escapes, numbers, booleans, nested arrays, and multiline strings', () => {
    const raw = String.raw`
BASIC = "line\nnext\ttab\"quote\"\\slash\rcr\bbs\fform"
LITERAL = 'C:\Users\anchor'
HASHED = "value # not a comment"
SINGLE_HASHED = 'lit # not a comment'
TRUE_VAL = true
FALSE_VAL = false
INT_VAL = 42
NEG_VAL = -7
DEC_VAL = 3.25
UNDERSCORE_VAL = 1_000_000
EMPTY_ARR = []
NESTED = [1, 2, [3, "four, five", [true], "six # ok"], 'seven']
MULTILINE_BASIC = """
line one = remains
line two # remains"""
MULTILINE_LITERAL = '''
raw \n text'''
SINGLE_LINE_MULTI = """inline value"""
SINGLE_LINE_LITERAL = '''raw inline'''
`;
    const toml = parseStellarToml(raw);

    expect(toml.BASIC).toBe('line\nnext\ttab"quote"\\slash\rcr\bbs\fform');
    expect(toml.LITERAL).toBe('C:\\Users\\anchor');
    expect(toml.HASHED).toBe('value # not a comment');
    expect(toml.SINGLE_HASHED).toBe('lit # not a comment');
    expect(toml.TRUE_VAL).toBe(true);
    expect(toml.FALSE_VAL).toBe(false);
    expect(toml.INT_VAL).toBe(42);
    expect(toml.NEG_VAL).toBe(-7);
    expect(toml.DEC_VAL).toBe(3.25);
    expect(toml.UNDERSCORE_VAL).toBe(1_000_000);
    expect(toml.EMPTY_ARR).toEqual([]);
    expect(toml.NESTED).toEqual([1, 2, [3, 'four, five', [true], 'six # ok'], 'seven']);
    expect(toml.MULTILINE_BASIC).toBe('line one = remains\nline two # remains');
    expect(toml.MULTILINE_LITERAL).toBe('raw \\n text');
    expect(toml.SINGLE_LINE_MULTI).toBe('inline value');
    expect(toml.SINGLE_LINE_LITERAL).toBe('raw inline');
  });

  it('parses multiline arrays with comments, escaped quotes, and CRLF line endings', () => {
    const raw = [
      'VERSION = "2.0.0"',
      'ACCOUNTS = [',
      '  "GAAAA\\"A]", # trailing comment',
      "  'GBBB[B',",
      '  "GCCC",',
      ']',
      'DOC = """',
      'first line',
      'second line"""',
      "RAW = '''",
      "raw line'''",
      '[DOCUMENTATION]',
      'ORG_NAME = "CRLF Anchor"',
    ].join('\r\n');

    const toml = parseStellarToml(raw);
    expect(toml.VERSION).toBe('2.0.0');
    expect(toml.ACCOUNTS).toEqual(['GAAAA"A]', 'GBBB[B', 'GCCC']);
    expect(toml.DOC).toBe('first line\nsecond line');
    expect(toml.RAW).toBe('raw line');
    expect(toml.DOCUMENTATION?.ORG_NAME).toBe('CRLF Anchor');
  });

  it('rejects malformed TOML values, strings, arrays, tables, and keys', () => {
    const malformed = [
      'EMPTY = ',
      'BAD_ESCAPE = "oops\\q"',
      'BAD_QUOTE = "inside " quote"',
      'TRAILING_ESCAPE = "abc\\"',
      'UNCLOSED_MULTI_BASIC = """abc',
      "UNCLOSED_MULTI_LITERAL = '''abc",
      "UNCLOSED_LITERAL = 'abc",
      "BAD_LITERAL = 'has ' quote'",
      'BAD_BOOL = maybe',
      'BAD_NUMBER = 1.2.3',
      '= "no key"',
      'bad key = "space"',
      '[BAD TABLE]\nkey = "x"',
      'ARR_BAD_END = [1, 2] trailing',
      'ARR_EXTRA_CLOSE = [1, 2]]',
      '[[CURRENCIES]\ncode = "USDC"',
      '[DOCUMENTATION\nORG_NAME = "x"',
      'CURRENCIES = "not array"\n[[CURRENCIES]]\ncode = "USDC"',
      '[[CURRENCIES]]\ncode = "USDC"\n[CURRENCIES]',
      'VERSION = "2.0.0"\n[VERSION]',
      '[]',
      '[__proto__]\nkey = "x"',
    ];

    for (const source of malformed) {
      expect(() => parseStellarToml(source), source).toThrow(StellarKitError);
    }
  });

  it('validates domain inputs before fetching unsafe endpoints', async () => {
    const fetchFn = vi.fn<typeof fetch>();
    const invalidDomains = [
      '',
      'exa mple.com',
      'ftp://example.com',
      'http://insecure.example.com',
      'https://user:pass@example.com',
      'https://example.com/path',
      'https://example.com/?query=1',
      'https://example.com/#fragment',
    ];

    for (const domain of invalidDomains) {
      await expect(fetchStellarToml(domain, { fetchFn })).rejects.toMatchObject({
        code: StellarErrorCode.TRANSACTION_MALFORMED,
      });
    }
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('normalizes trailing slashes, bypasses cache when TTL is zero, and handles header/body failures', async () => {
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => mockResponse('VERSION = "2.0.0"\n'));
    await fetchStellarToml('https://anchor.example.com///', { fetchFn, cacheTtlMs: 0 });
    await fetchStellarToml('anchor.example.com/', { fetchFn, cacheTtlMs: 0 });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(fetchFn).toHaveBeenNthCalledWith(
      1,
      'https://anchor.example.com/.well-known/stellar.toml',
      expect.objectContaining({ signal: undefined }),
    );

    const nonNumericHeaderFetch = vi.fn<typeof fetch>().mockResolvedValue(
      mockResponse('VERSION = "2.0.0"\n', 200, {
        'content-length': 'not-a-number',
      }),
    );
    const headerToml = await fetchStellarToml('headers.example.com', {
      fetchFn: nonNumericHeaderFetch,
      cacheTtlMs: 0,
    });
    expect(headerToml.VERSION).toBe('2.0.0');

    const missingHeadersFetch = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      status: 200,
      headers: undefined,
      text: async () => 'VERSION = "2.1.0"\n',
    } as unknown as Response);
    const noHeadersToml = await fetchStellarToml('noheaders.example.com', {
      fetchFn: missingHeadersFetch,
      cacheTtlMs: 0,
    });
    expect(noHeadersToml.VERSION).toBe('2.1.0');

    const readFailureFetch = vi.fn<typeof fetch>().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      text: async () => {
        throw new Error('socket closed');
      },
    } as unknown as Response);
    await expect(
      fetchStellarToml('readfail.example.com', { fetchFn: readFailureFetch, cacheTtlMs: 0 }),
    ).rejects.toBeInstanceOf(StellarKitError);

    const smallCapFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(mockResponse('VERSION = "2.0.0"\n'));
    await expect(
      fetchStellarToml('cap.example.com', {
        fetchFn: smallCapFetch,
        maxBytes: 5,
        cacheTtlMs: 0,
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.TRANSACTION_TOO_LARGE });
  });

  it('returns undefined from findCurrencyInToml when CURRENCIES is missing or invalid', () => {
    expect(findCurrencyInToml({}, 'USDC')).toBeUndefined();
    expect(findCurrencyInToml({ CURRENCIES: 'invalid' as never }, 'USDC')).toBeUndefined();
  });
});
