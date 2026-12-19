import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Sep38Client, isQuoteExpired, isValidSep38Asset, validateSep38Asset } from './sep38';
import { StellarErrorCode, StellarKitError } from '../errors';

const BASE_URL = 'https://anchor.example.com/sep38';
const USDC = 'stellar:USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';

function mockJsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: vi.fn().mockResolvedValue(body),
  } as unknown as Response;
}

describe('SEP-38 asset validation', () => {
  it('accepts valid stellar and iso4217 identifiers', () => {
    expect(isValidSep38Asset(USDC)).toBe(true);
    expect(isValidSep38Asset('iso4217:USD')).toBe(true);
    expect(isValidSep38Asset('stellar:native')).toBe(true);
  });

  it('rejects malformed identifiers', () => {
    expect(isValidSep38Asset('stellar:XLM')).toBe(false);
    expect(isValidSep38Asset('stellar:USDC:invalid')).toBe(false);
    expect(isValidSep38Asset('iso4217:usd')).toBe(false);
    expect(isValidSep38Asset('iso4217:US')).toBe(false);
    expect(isValidSep38Asset('')).toBe(false);
    expect(() => validateSep38Asset('bad')).toThrow(StellarKitError);
  });
});

describe('isQuoteExpired', () => {
  const now = new Date('2026-12-19T12:00:00Z');

  it('detects expired quotes', () => {
    expect(isQuoteExpired({ expires_at: '2026-12-19T11:59:59Z' }, now)).toBe(true);
    expect(isQuoteExpired({ expires_at: '2026-12-19T11:59:59' }, now)).toBe(true);
  });

  it('detects active quotes', () => {
    expect(isQuoteExpired({ expires_at: '2026-12-19T12:00:01Z' }, now)).toBe(false);
    expect(isQuoteExpired({ expires_at: '2026-12-19T12:00:01' }, now)).toBe(false);
  });

  it('treats the exact expiration time as expired', () => {
    expect(isQuoteExpired({ expires_at: '2026-12-19T12:00:00Z' }, now)).toBe(true);
  });

  it('treats missing or invalid timestamps as expired', () => {
    expect(isQuoteExpired({ expires_at: '' }, now)).toBe(true);
    expect(isQuoteExpired({ expires_at: 'not-a-date' }, now)).toBe(true);
  });
});

describe('Sep38Client', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let client: Sep38Client;

  beforeEach(() => {
    fetchMock = vi.fn();
    client = new Sep38Client(BASE_URL, {
      fetch: fetchMock as unknown as typeof fetch,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects an invalid base URL', () => {
    expect(() => new Sep38Client('')).toThrow(StellarKitError);
    expect(() => new Sep38Client('not a url')).toThrow(StellarKitError);
  });

  it('calls GET /info', async () => {
    const body = { assets: [{ asset: 'iso4217:USD' }, { asset: USDC }] };
    fetchMock.mockResolvedValueOnce(mockJsonResponse(body));

    const result = await client.getInfo();
    expect(result).toEqual(body);
    expect(fetchMock).toHaveBeenCalledWith(
      `${BASE_URL}/info`,
      expect.objectContaining({ headers: expect.objectContaining({ Accept: 'application/json' }) }),
    );
  });

  it('calls GET /prices with query parameters and validates sell_asset', async () => {
    const body = { buy_assets: [{ asset: USDC, price: '1.00', decimals: 2 }] };
    fetchMock.mockResolvedValueOnce(mockJsonResponse(body));

    const result = await client.getPrices({ sell_asset: 'iso4217:USD', sell_amount: '100' });
    expect(result).toEqual(body);

    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toBe(`${BASE_URL}/prices?sell_asset=iso4217%3AUSD&sell_amount=100`);
  });

  it('calls GET /prices with buy_asset', async () => {
    fetchMock.mockResolvedValueOnce(mockJsonResponse({ sell_assets: [] }));
    await client.getPrices({ buy_asset: USDC, buy_amount: '100' });
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toBe(`${BASE_URL}/prices?buy_asset=${encodeURIComponent(USDC)}&buy_amount=100`);
  });

  it('rejects GET /prices without sell_asset or buy_asset before fetching', async () => {
    await expect(client.getPrices({})).rejects.toMatchObject({
      code: StellarErrorCode.VALIDATION_ERROR,
    });
    await expect(
      client.getPrices({ sell_asset: 'iso4217:USD', buy_asset: USDC }),
    ).rejects.toMatchObject({ code: StellarErrorCode.VALIDATION_ERROR });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects invalid asset identifiers before fetching', async () => {
    await expect(
      client.getPrices({ sell_asset: 'stellar:USDC:not-an-issuer', sell_amount: '10' }),
    ).rejects.toBeInstanceOf(StellarKitError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('calls GET /price', async () => {
    const body = {
      price: '1.00',
      sell_amount: '100',
      buy_amount: '100',
      sell_asset: 'iso4217:USD',
      buy_asset: USDC,
    };
    fetchMock.mockResolvedValueOnce(mockJsonResponse(body));

    const result = await client.getIndicativePrice({
      sell_asset: 'iso4217:USD',
      buy_asset: USDC,
      sell_amount: '100',
    });
    expect(result).toEqual(body);
    const [url] = fetchMock.mock.calls[0] as [string];
    expect(url).toContain(`${BASE_URL}/price?`);
    expect(url).toContain('sell_asset=iso4217%3AUSD');
    expect(url).toContain(`buy_asset=${encodeURIComponent(USDC)}`);
  });

  it.each([
    [{ sell_asset: 'iso4217:USD', buy_asset: USDC }],
    [{ sell_asset: 'iso4217:USD', buy_asset: USDC, sell_amount: '10', buy_amount: '10' }],
    [{ sell_asset: 'iso4217:USD', buy_asset: USDC, sell_amount: 'abc' }],
  ])('rejects invalid GET /price parameters %j', async (params) => {
    await expect(client.getIndicativePrice(params)).rejects.toMatchObject({
      code: StellarErrorCode.VALIDATION_ERROR,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('calls POST /quote with JWT authentication', async () => {
    const quote = {
      id: 'quote-1',
      expires_at: '2030-01-01T00:00:00Z',
      price: '1.00',
      sell_asset: 'iso4217:USD',
      sell_amount: '100',
      buy_asset: USDC,
      buy_amount: '100',
    };
    fetchMock.mockResolvedValueOnce(mockJsonResponse(quote, 201));

    const result = await client.createFirmQuote(
      { sell_asset: 'iso4217:USD', buy_asset: USDC, sell_amount: '100' },
      'jwt-token',
    );
    expect(result).toEqual(quote);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE_URL}/quote`);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual(
      expect.objectContaining({
        Authorization: 'Bearer jwt-token',
        'Content-Type': 'application/json',
      }),
    );
    expect(JSON.parse(init.body as string)).toEqual({
      sell_asset: 'iso4217:USD',
      buy_asset: USDC,
      sell_amount: '100',
    });
  });

  it('requires a JWT for POST /quote', async () => {
    await expect(
      client.createFirmQuote(
        { sell_asset: 'iso4217:USD', buy_asset: USDC, sell_amount: '100' },
        '',
      ),
    ).rejects.toMatchObject({ code: StellarErrorCode.VALIDATION_ERROR });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('calls GET /quote/:id with JWT authentication', async () => {
    const quote = { id: 'quote 1', expires_at: '2030-01-01T00:00:00Z' };
    fetchMock.mockResolvedValueOnce(mockJsonResponse(quote));

    const result = await client.getQuote('quote 1', 'jwt-token');
    expect(result).toEqual(quote);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE_URL}/quote/quote%201`);
    expect(init.headers).toEqual(expect.objectContaining({ Authorization: 'Bearer jwt-token' }));
  });

  it('requires id and JWT for GET /quote/:id', async () => {
    await expect(client.getQuote('', 'jwt-token')).rejects.toMatchObject({
      code: StellarErrorCode.VALIDATION_ERROR,
    });
    await expect(client.getQuote('quote-1', '')).rejects.toMatchObject({
      code: StellarErrorCode.VALIDATION_ERROR,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps HTTP error responses to StellarKitError', async () => {
    fetchMock.mockResolvedValueOnce(
      mockJsonResponse({ error: 'The requested asset is not supported.' }, 400),
    );

    await expect(
      client.getIndicativePrice({
        sell_asset: 'iso4217:USD',
        buy_asset: USDC,
        sell_amount: '100',
      }),
    ).rejects.toMatchObject({
      name: 'StellarKitError',
      code: StellarErrorCode.HTTP_ERROR,
      message: 'The requested asset is not supported.',
      originalError: expect.objectContaining({ status: 400 }),
    });
  });

  it('uses a fallback HTTP error message when the body has no error field', async () => {
    fetchMock.mockResolvedValueOnce(mockJsonResponse({}, 403));
    await expect(client.getInfo()).rejects.toMatchObject({
      code: StellarErrorCode.HTTP_ERROR,
      message: 'SEP-38 request failed with status 403.',
    });
  });

  it('maps network failures to StellarKitError', async () => {
    fetchMock.mockRejectedValue(new Error('Bad auth signature'));
    await expect(client.getInfo()).rejects.toBeInstanceOf(StellarKitError);
    await expect(client.getInfo()).rejects.toMatchObject({
      code: StellarErrorCode.BAD_AUTH,
    });
  });

  it('rejects a non-JSON success response', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: vi.fn().mockRejectedValue(new SyntaxError('Unexpected token')),
    } as unknown as Response);
    await expect(client.getInfo()).rejects.toMatchObject({
      code: StellarErrorCode.HTTP_ERROR,
    });
  });
});
