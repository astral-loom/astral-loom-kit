import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StellarErrorCode, StellarKitError } from '../errors';
import { clearStellarTomlCache, fetchStellarToml, parseStellarToml } from './toml';
import { Sep31Client } from './sep31';
import { Sep24Client, listenForSep24PostMessage } from './sep24';
import { Sep6Client } from './sep6';

const JWT = 'eyJhbGciOiJIUzI1NiJ9.super-secret-payload.signature';
const ANCHOR = 'https://anchor.example';
const TOML_TEXT = `
# Anchor metadata
NETWORK_PASSPHRASE = "Test SDF Network ; September 2015"
TRANSFER_SERVER = "https://anchor.example/sep6"
TRANSFER_SERVER_SEP0024 = 'https://anchor.example/sep24'
DIRECT_PAYMENT_SERVER = "https://anchor.example/sep31" # direct payments

[MAINNET]
TRANSFER_SERVER = "https://ignored.example"
`;

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function textResponse(body: string, status = 200): Response {
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain' } });
}

function mockFetch(...responses: Response[]) {
  const queue = [...responses];
  return vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => {
    const next = queue.shift();
    if (!next) throw new Error('Unexpected fetch call');
    return next;
  });
}

function asFetch(fn: ReturnType<typeof vi.fn>): typeof fetch {
  return fn as unknown as typeof fetch;
}

function auth(init?: RequestInit): string | undefined {
  return (init?.headers as Record<string, string> | undefined)?.Authorization;
}

beforeEach(() => {
  clearStellarTomlCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('stellar.toml discovery', () => {
  it('parses top-level double-quoted, single-quoted, and unquoted values and ignores tables', () => {
    const parsed = parseStellarToml(TOML_TEXT);
    expect(parsed.TRANSFER_SERVER).toBe('https://anchor.example/sep6');
    expect(parsed.TRANSFER_SERVER_SEP0024).toBe('https://anchor.example/sep24');
    expect(parsed.DIRECT_PAYMENT_SERVER).toBe('https://anchor.example/sep31');
    expect(parsed.NETWORK_PASSPHRASE).toBe('Test SDF Network ; September 2015');
  });

  it('fetches /.well-known/stellar.toml over HTTPS and rejects HTTP or missing TOML', async () => {
    const fetchMock = mockFetch(textResponse(TOML_TEXT));
    const toml = await fetchStellarToml('anchor.example', { fetchFn: asFetch(fetchMock) });
    expect(toml.DIRECT_PAYMENT_SERVER).toBe('https://anchor.example/sep31');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://anchor.example/.well-known/stellar.toml',
      expect.objectContaining({ signal: undefined }),
    );

    await expect(
      fetchStellarToml('http://anchor.example', { fetchFn: asFetch(fetchMock) }),
    ).rejects.toBeInstanceOf(StellarKitError);

    const notFound = mockFetch(textResponse('missing', 404));
    await expect(
      fetchStellarToml('missing.example', { fetchFn: asFetch(notFound) }),
    ).rejects.toBeInstanceOf(StellarKitError);
  });
});

describe('Sep31Client', () => {
  it('discovers DIRECT_PAYMENT_SERVER from stellar.toml and caches discovery', async () => {
    const fetchMock = mockFetch(
      textResponse(TOML_TEXT),
      jsonResponse({ receive: { USDC: { enabled: true, min_amount: 1, max_amount: 1000 } } }),
      jsonResponse({ receive: {} }),
    );
    const client = new Sep31Client({ domain: 'anchor.example', fetch: asFetch(fetchMock) });
    const info = await client.getInfo();
    expect(info.receive.USDC?.enabled).toBe(true);
    await client.getInfo();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://anchor.example/.well-known/stellar.toml',
    );
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe('https://anchor.example/sep31/info');
  });

  it('supports fromDomain and discovers over HTTPS', async () => {
    const fetchMock = mockFetch(textResponse(TOML_TEXT));
    const client = await Sep31Client.fromDomain('anchor.example', {
      fetch: asFetch(fetchMock),
    });
    expect(client).toBeInstanceOf(Sep31Client);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/.well-known/stellar.toml');
  });

  it('rejects non-HTTPS base URLs, HTTP discovered URLs, and missing TOML fields', async () => {
    expect(() => new Sep31Client('http://anchor.example')).toThrow(StellarKitError);
    expect(() => new Sep31Client('https://user:pass@anchor.example')).toThrow(StellarKitError);
    expect(() => new Sep31Client({ domain: 'anchor.example', baseUrl: ANCHOR })).toThrow(
      StellarKitError,
    );

    const insecureToml = mockFetch(
      textResponse('DIRECT_PAYMENT_SERVER = "http://anchor.example/sep31"'),
    );
    await expect(
      new Sep31Client({ domain: 'anchor.example', fetch: asFetch(insecureToml) }).getInfo(),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });

    const missingToml = mockFetch(textResponse('TRANSFER_SERVER = "https://anchor.example"'));
    await expect(
      new Sep31Client({ domain: 'anchor.example', fetch: asFetch(missingToml) }).getInfo(),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
  });

  it('creates, gets, and updates transactions with Bearer auth and snake_case fields', async () => {
    const transaction = { id: 'tx-1', status: 'pending_sender' };
    const fetchMock = mockFetch(
      jsonResponse({ receive: {} }),
      jsonResponse(transaction, 201),
      jsonResponse(transaction),
      jsonResponse({ ...transaction, status: 'pending_receiver' }),
    );
    const client = new Sep31Client({ baseUrl: ANCHOR, fetch: asFetch(fetchMock) });

    await client.getInfo();
    const created = await client.createTransaction(
      {
        amount: '42.5',
        assetCode: 'USDC',
        quoteId: 'quote-1',
        senderId: 'sender-1',
        receiverId: 'receiver-1',
        fields: { transaction: { purpose: 'invoice' } },
      },
      JWT,
    );
    expect(created.id).toBe('tx-1');

    const infoCall = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(auth(infoCall)).toBeUndefined();
    const createCall = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(auth(createCall)).toBe(`Bearer ${JWT}`);
    expect(createCall.method).toBe('POST');
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe('https://anchor.example/transactions');
    expect(JSON.parse(createCall.body as string)).toEqual({
      amount: '42.5',
      asset_code: 'USDC',
      quote_id: 'quote-1',
      sender_id: 'sender-1',
      receiver_id: 'receiver-1',
      fields: { transaction: { purpose: 'invoice' } },
    });

    await client.getTransaction('tx/1', JWT);
    const getCall = fetchMock.mock.calls[2]?.[1] as RequestInit;
    expect(auth(getCall)).toBe(`Bearer ${JWT}`);
    expect(String(fetchMock.mock.calls[2]?.[0])).toBe('https://anchor.example/transactions/tx%2F1');

    const updated = await client.updateTransaction(
      'tx-1',
      { transaction: { purpose: 'updated' } },
      JWT,
    );
    expect(updated.status).toBe('pending_receiver');
    const patchCall = fetchMock.mock.calls[3]?.[1] as RequestInit;
    expect(patchCall.method).toBe('PATCH');
    expect(auth(patchCall)).toBe(`Bearer ${JWT}`);
    expect(JSON.parse(patchCall.body as string)).toEqual({
      fields: { transaction: { purpose: 'updated' } },
    });
  });

  it('maps transaction_info_needed and customer_info_needed errors with typed metadata and no token', async () => {
    const fetchMock = mockFetch(
      jsonResponse(
        {
          error: 'transaction_info_needed',
          fields: { transaction: { purpose: { description: 'Invoice purpose' } } },
        },
        400,
      ),
      jsonResponse({ error: 'customer_info_needed', type: 'sep31-sender' }, 400),
    );
    const client = new Sep31Client({ baseUrl: ANCHOR, fetch: asFetch(fetchMock) });

    await expect(
      client.createTransaction({ amount: '10', assetCode: 'USDC' }, JWT),
    ).rejects.toMatchObject({
      code: StellarErrorCode.INVALID_INPUT,
      anchorError: {
        code: 'transaction_info_needed',
        fields: { transaction: { purpose: { description: 'Invoice purpose' } } },
      },
    });

    await expect(client.getTransaction('tx-1', JWT)).rejects.toMatchObject({
      code: StellarErrorCode.INVALID_INPUT,
      anchorError: { code: 'customer_info_needed', type: 'sep31-sender' },
    });

    for (const call of fetchMock.mock.calls) {
      const init = call[1] as RequestInit;
      expect(auth(init)).toBe(`Bearer ${JWT}`);
    }
    try {
      await client.getTransaction('tx-1', JWT);
    } catch (error) {
      const mapped = error as StellarKitError;
      expect(mapped.message).not.toContain(JWT);
      expect(JSON.stringify(mapped)).not.toContain(JWT);
    }
  });

  it('validates input, maps HTTP 401/429 and network failures without leaking the JWT', async () => {
    const fetchMock = mockFetch(
      jsonResponse({ error: 'authentication_required' }, 401),
      jsonResponse({ error: 'rate_limit' }, 429, { 'Retry-After': '2' }),
    );
    const client = new Sep31Client({ baseUrl: ANCHOR, fetch: asFetch(fetchMock) });

    await expect(
      client.createTransaction({ amount: '-1', assetCode: 'USDC' }, JWT),
    ).rejects.toBeInstanceOf(StellarKitError);
    await expect(
      client.createTransaction({ amount: '1', assetCode: 'USDC' }, ''),
    ).rejects.toBeInstanceOf(StellarKitError);
    await expect(client.updateTransaction('tx', null as never, JWT)).rejects.toBeInstanceOf(
      StellarKitError,
    );

    await expect(client.getTransaction('tx-1', JWT)).rejects.toMatchObject({
      code: StellarErrorCode.NOT_AUTHORIZED,
      anchorError: { code: 'authentication_required' },
    });
    await expect(client.getTransaction('tx-1', JWT)).rejects.toMatchObject({
      code: StellarErrorCode.RATE_LIMITED,
      isRetryable: true,
      retryAfterMs: 2000,
    });

    const networkMock = vi.fn(async () => {
      throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    });
    const networkClient = new Sep31Client({ baseUrl: ANCHOR, fetch: asFetch(networkMock) });
    await expect(networkClient.getTransaction('tx-1', JWT)).rejects.toMatchObject({
      code: StellarErrorCode.NETWORK_UNAVAILABLE,
    });
  });
});

describe('Sep24Client', () => {
  it('gets info and starts deposit/withdraw with form encoding and Bearer auth', async () => {
    const fetchMock = mockFetch(
      jsonResponse({ assets: { USDC: { enabled: true, min_amount: 1 } } }),
      jsonResponse({ type: 'interactive_customer_info_needed', url: 'https://x', id: 'd1' }),
      jsonResponse({ type: 'interactive_customer_info_needed', url: 'https://x', id: 'w1' }),
    );
    const client = new Sep24Client({ baseUrl: ANCHOR, fetch: asFetch(fetchMock) });

    const info = await client.getInfo();
    expect(info.assets.USDC?.enabled).toBe(true);

    await client.startDeposit(
      {
        assetCode: 'USDC',
        amount: '25',
        account: 'GACCOUNT',
        quoteId: 'q-1',
        claimableBalanceSupported: true,
        fields: { email_address: 'user@example.com' },
      },
      JWT,
    );
    const depositCall = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe(
      'https://anchor.example/transactions/deposit/interactive',
    );
    expect(auth(depositCall)).toBe(`Bearer ${JWT}`);
    expect((depositCall.headers as Record<string, string>)['Content-Type']).toBe(
      'application/x-www-form-urlencoded',
    );
    const depositBody = new URLSearchParams(depositCall.body as string);
    expect(depositBody.get('asset_code')).toBe('USDC');
    expect(depositBody.get('amount')).toBe('25');
    expect(depositBody.get('account')).toBe('GACCOUNT');
    expect(depositBody.get('quote_id')).toBe('q-1');
    expect(depositBody.get('claimable_balance_supported')).toBe('true');
    expect(depositBody.get('email_address')).toBe('user@example.com');

    await client.startWithdraw({ assetCode: 'USDC', amount: '10', memo: 'withdraw' }, JWT);
    const withdrawCall = fetchMock.mock.calls[2]?.[1] as RequestInit;
    expect(String(fetchMock.mock.calls[2]?.[0])).toBe(
      'https://anchor.example/transactions/withdraw/interactive',
    );
    expect(auth(withdrawCall)).toBe(`Bearer ${JWT}`);
    expect(new URLSearchParams(withdrawCall.body as string).get('memo')).toBe('withdraw');
  });

  it('discovers TRANSFER_SERVER_SEP0024 (or TRANSFER_SERVER) and rejects non-HTTPS discovery', async () => {
    const fetchMock = mockFetch(
      textResponse(TOML_TEXT),
      jsonResponse({ assets: {} }),
      textResponse('TRANSFER_SERVER = "https://legacy.example"'),
      jsonResponse({ assets: {} }),
    );
    const modern = new Sep24Client({ domain: 'anchor.example', fetch: asFetch(fetchMock) });
    await modern.getInfo();
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe('https://anchor.example/sep24/info');

    const legacy = new Sep24Client({ domain: 'legacy.example', fetch: asFetch(fetchMock) });
    await legacy.getInfo();
    expect(String(fetchMock.mock.calls[3]?.[0])).toBe('https://legacy.example/info');

    const insecure = mockFetch(textResponse('TRANSFER_SERVER_SEP0024 = "http://insecure.example"'));
    await expect(
      new Sep24Client({ domain: 'insecure.example', fetch: asFetch(insecure) }).getInfo(),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
  });

  it('gets a transaction and maps anchor errors', async () => {
    const fetchMock = mockFetch(
      jsonResponse({ transaction: { id: 'tx-1', status: 'pending_anchor' } }),
      jsonResponse({ error: 'authentication_required', type: 'authentication_required' }, 403),
    );
    const client = new Sep24Client({ baseUrl: ANCHOR, fetch: asFetch(fetchMock) });

    await expect(client.getTransaction('tx-1', JWT)).resolves.toMatchObject({
      id: 'tx-1',
      status: 'pending_anchor',
    });
    const call = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe('https://anchor.example/transaction?id=tx-1');
    expect(auth(call)).toBe(`Bearer ${JWT}`);

    await expect(client.getTransaction('tx-1', JWT)).rejects.toMatchObject({
      code: StellarErrorCode.NOT_AUTHORIZED,
      anchorError: { code: 'authentication_required' },
    });
    try {
      await client.getTransaction('tx-2', JWT);
    } catch (error) {
      expect((error as StellarKitError).message).not.toContain(JWT);
    }
  });

  it('polls lifecycle changes until a terminal status and emits only changes', async () => {
    const fetchMock = mockFetch(
      jsonResponse({ transaction: { id: 'tx-1', status: 'incomplete' } }),
      jsonResponse({ transaction: { id: 'tx-1', status: 'pending_user_transfer_start' } }),
      jsonResponse({ transaction: { id: 'tx-1', status: 'pending_user_transfer_start' } }),
      jsonResponse({ transaction: { id: 'tx-1', status: 'completed' } }),
    );
    const client = new Sep24Client({ baseUrl: ANCHOR, fetch: asFetch(fetchMock) });
    const statuses: string[] = [];
    const result = await client.pollUntilTerminal('tx-1', JWT, {
      pollIntervalMs: 0,
      maxAttempts: 10,
      onStatusChange: (transaction) => statuses.push(transaction.status),
    });
    expect(result.status).toBe('completed');
    expect(statuses).toEqual(['incomplete', 'pending_user_transfer_start', 'completed']);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('rejects polling when attempts are exhausted or the signal aborts, and validates options', async () => {
    const fetchMock = mockFetch(
      jsonResponse({ transaction: { id: 'tx-1', status: 'pending_anchor' } }),
      jsonResponse({ transaction: { id: 'tx-1', status: 'pending_anchor' } }),
    );
    const client = new Sep24Client({ baseUrl: ANCHOR, fetch: asFetch(fetchMock) });
    await expect(
      client.pollUntilTerminal('tx-1', JWT, { pollIntervalMs: 0, maxAttempts: 2 }),
    ).rejects.toMatchObject({ code: StellarErrorCode.TX_EXPIRED });

    const controller = new AbortController();
    controller.abort();
    const abortFetch = mockFetch(
      jsonResponse({ transaction: { id: 'tx-1', status: 'incomplete' } }),
    );
    const abortClient = new Sep24Client({ baseUrl: ANCHOR, fetch: asFetch(abortFetch) });
    await expect(
      abortClient.pollUntilTerminal('tx-1', JWT, {
        pollIntervalMs: 0,
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.ABORTED });
    expect(abortFetch).not.toHaveBeenCalled();

    await expect(
      client.pollUntilTerminal('tx-1', JWT, { pollIntervalMs: -1 }),
    ).rejects.toBeInstanceOf(StellarKitError);
    await expect(client.pollUntilTerminal('tx-1', JWT, { maxAttempts: 0 })).rejects.toBeInstanceOf(
      StellarKitError,
    );
  });

  it('strictly validates postMessage origin, transaction id, source, and teardown', () => {
    expect(() =>
      listenForSep24PostMessage({
        expectedOrigin: 'https://anchor.example',
        transactionId: 'tx-1',
        onUpdate: () => {},
      }),
    ).toThrow(StellarKitError);

    const target = new EventTarget();
    vi.stubGlobal('window', target);
    const updates: string[] = [];
    const controller = new AbortController();
    const stop = listenForSep24PostMessage({
      expectedOrigin: 'https://anchor.example/popup',
      transactionId: 'tx-1',
      onUpdate: (transaction) => updates.push(transaction.status),
      signal: controller.signal,
    });

    target.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://evil.example',
        data: { transaction: { id: 'tx-1', status: 'completed' } },
      }),
    );
    target.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://anchor.example',
        data: { transaction: { id: 'other', status: 'completed' } },
      }),
    );
    target.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://anchor.example',
        data: { source: 'other', transaction: { id: 'tx-1', status: 'completed' } },
      }),
    );
    expect(updates).toEqual([]);

    target.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://anchor.example',
        data: { source: 'sep24', transaction: { id: 'tx-1', status: 'pending_anchor' } },
      }),
    );
    target.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://anchor.example',
        data: { transaction: { id: 'tx-1', status: 'completed' } },
      }),
    );
    expect(updates).toEqual(['pending_anchor', 'completed']);

    controller.abort();
    stop();
    target.dispatchEvent(
      new MessageEvent('message', {
        origin: 'https://anchor.example',
        data: { transaction: { id: 'tx-1', status: 'error' } },
      }),
    );
    expect(updates).toEqual(['pending_anchor', 'completed']);
  });

  it('rejects malformed expectedOrigin values', () => {
    vi.stubGlobal('window', new EventTarget());
    for (const expectedOrigin of [
      'not-a-url',
      'ftp://anchor.example',
      'https://u:p@anchor.example',
    ]) {
      expect(() =>
        listenForSep24PostMessage({
          expectedOrigin,
          transactionId: 'tx-1',
          onUpdate: () => {},
        }),
      ).toThrow(StellarKitError);
    }
  });
});

describe('Sep6Client', () => {
  it('discovers TRANSFER_SERVER from stellar.toml and supports explicit base URLs', async () => {
    const fetchMock = mockFetch(textResponse(TOML_TEXT), jsonResponse({ deposit: {} }));
    const client = new Sep6Client({ domain: 'anchor.example', fetch: asFetch(fetchMock) });
    await client.getInfo();
    expect(String(fetchMock.mock.calls[0]?.[0])).toBe(
      'https://anchor.example/.well-known/stellar.toml',
    );
    expect(String(fetchMock.mock.calls[1]?.[0])).toBe('https://anchor.example/sep6/info');

    const fromDomainFetch = mockFetch(textResponse(TOML_TEXT));
    const discovered = await Sep6Client.fromDomain('anchor.example', {
      fetch: asFetch(fromDomainFetch),
    });
    expect(discovered).toBeInstanceOf(Sep6Client);

    expect(() => new Sep6Client('http://anchor.example')).toThrow(StellarKitError);
    expect(() => new Sep6Client({})).toThrow(StellarKitError);
  });

  it('covers getInfo, getFee, deposit, withdraw, getTransaction, and getTransactions', async () => {
    const fetchMock = mockFetch(
      jsonResponse({ deposit: { USDC: { enabled: true } }, fee: { enabled: true } }),
      jsonResponse({ fee: '1.25' }),
      jsonResponse({ how: 'bank_transfer', id: 'dep-1' }),
      jsonResponse({ account_id: 'GACCOUNT', memo: 'memo', id: 'wd-1' }),
      jsonResponse({ transaction: { id: 'tx-1', status: 'pending_anchor' } }),
      jsonResponse({
        transactions: [
          { id: 'tx-1', status: 'completed' },
          { id: 'tx-2', status: 'pending_anchor' },
        ],
      }),
    );
    const client = new Sep6Client({ baseUrl: ANCHOR, fetch: asFetch(fetchMock) });

    await client.getInfo(JWT);
    expect(auth(fetchMock.mock.calls[0]?.[1] as RequestInit)).toBe(`Bearer ${JWT}`);

    const fee = await client.getFee(
      { operation: 'deposit', assetCode: 'USDC', amount: '100', type: 'bank' },
      JWT,
    );
    expect(fee.fee).toBe('1.25');
    const feeUrl = new URL(String(fetchMock.mock.calls[1]?.[0]));
    expect(feeUrl.pathname).toBe('/fee');
    expect(feeUrl.searchParams.get('operation')).toBe('deposit');
    expect(feeUrl.searchParams.get('asset_code')).toBe('USDC');
    expect(feeUrl.searchParams.get('amount')).toBe('100');
    expect(feeUrl.searchParams.get('type')).toBe('bank');
    expect(auth(fetchMock.mock.calls[1]?.[1] as RequestInit)).toBe(`Bearer ${JWT}`);

    const deposit = await client.deposit(
      {
        assetCode: 'USDC',
        account: 'GACCOUNT',
        amount: '50',
        emailAddress: 'user@example.com',
        fundingMethod: 'bank_transfer',
        claimableBalanceSupported: true,
        fields: { country_code: 'NG' },
        jwt: JWT,
      },
      undefined,
    );
    expect(deposit.how).toBe('bank_transfer');
    const depositUrl = new URL(String(fetchMock.mock.calls[2]?.[0]));
    expect(depositUrl.pathname).toBe('/deposit');
    expect(depositUrl.searchParams.get('asset_code')).toBe('USDC');
    expect(depositUrl.searchParams.get('account')).toBe('GACCOUNT');
    expect(depositUrl.searchParams.get('amount')).toBe('50');
    expect(depositUrl.searchParams.get('email_address')).toBe('user@example.com');
    expect(depositUrl.searchParams.get('funding_method')).toBe('bank_transfer');
    expect(depositUrl.searchParams.get('claimable_balance_supported')).toBe('true');
    expect(depositUrl.searchParams.get('country_code')).toBe('NG');
    expect(auth(fetchMock.mock.calls[2]?.[1] as RequestInit)).toBe(`Bearer ${JWT}`);

    const withdrawal = await client.withdraw(
      {
        assetCode: 'USDC',
        fundingMethod: 'bank_transfer',
        account: 'GACCOUNT',
        amount: '20',
        dest: '1234',
        destExtra: 'branch',
        memo: 'withdraw memo',
        refundMemo: 'refund memo',
        refundMemoType: 'text',
        fields: { country_code: 'NG' },
      },
      JWT,
    );
    expect(withdrawal.id).toBe('wd-1');
    const withdrawUrl = new URL(String(fetchMock.mock.calls[3]?.[0]));
    expect(withdrawUrl.pathname).toBe('/withdraw');
    expect(withdrawUrl.searchParams.get('funding_method')).toBe('bank_transfer');
    expect(withdrawUrl.searchParams.get('dest')).toBe('1234');
    expect(withdrawUrl.searchParams.get('dest_extra')).toBe('branch');
    expect(withdrawUrl.searchParams.get('refund_memo')).toBe('refund memo');
    expect(withdrawUrl.searchParams.get('refund_memo_type')).toBe('text');
    expect(withdrawUrl.searchParams.get('country_code')).toBe('NG');
    expect(auth(fetchMock.mock.calls[3]?.[1] as RequestInit)).toBe(`Bearer ${JWT}`);

    const transaction = await client.getTransaction('tx-1', JWT);
    expect(transaction.status).toBe('pending_anchor');
    const txUrl = new URL(String(fetchMock.mock.calls[4]?.[0]));
    expect(txUrl.pathname).toBe('/transaction');
    expect(txUrl.searchParams.get('id')).toBe('tx-1');
    expect(auth(fetchMock.mock.calls[4]?.[1] as RequestInit)).toBe(`Bearer ${JWT}`);

    const transactions = await client.getTransactions(
      {
        assetCode: 'USDC',
        account: 'GACCOUNT',
        limit: 10,
        kind: 'deposit',
        noOlderThan: '2026-01-01T00:00:00Z',
        pagingId: 'page-2',
        lang: 'en',
      },
      JWT,
    );
    expect(transactions).toHaveLength(2);
    const listUrl = new URL(String(fetchMock.mock.calls[5]?.[0]));
    expect(listUrl.pathname).toBe('/transactions');
    expect(listUrl.searchParams.get('asset_code')).toBe('USDC');
    expect(listUrl.searchParams.get('account')).toBe('GACCOUNT');
    expect(listUrl.searchParams.get('limit')).toBe('10');
    expect(listUrl.searchParams.get('kind')).toBe('deposit');
    expect(listUrl.searchParams.get('no_older_than')).toBe('2026-01-01T00:00:00Z');
    expect(listUrl.searchParams.get('paging_id')).toBe('page-2');
    expect(listUrl.searchParams.get('lang')).toBe('en');
    expect(auth(fetchMock.mock.calls[5]?.[1] as RequestInit)).toBe(`Bearer ${JWT}`);
  });

  it('maps non_interactive_customer_info_needed and customer_info_status with typed metadata', async () => {
    const fetchMock = mockFetch(
      jsonResponse(
        { type: 'non_interactive_customer_info_needed', fields: ['account', 'first_name'] },
        403,
      ),
      jsonResponse(
        {
          type: 'customer_info_status',
          status: 'pending',
          more_info_url: 'https://anchor.example/kyc/1',
          eta: 120,
        },
        403,
      ),
    );
    const client = new Sep6Client({ baseUrl: ANCHOR, fetch: asFetch(fetchMock) });

    const depositError = await client
      .deposit({ assetCode: 'USDC', account: 'GACCOUNT' }, JWT)
      .catch((caught: unknown) => caught as StellarKitError);
    expect(depositError).toMatchObject({
      code: StellarErrorCode.NOT_AUTHORIZED,
      anchorError: {
        code: 'non_interactive_customer_info_needed',
        fields: ['account', 'first_name'],
      },
    });
    expect(depositError.message).toContain('non_interactive_customer_info_needed');
    expect(depositError.message).not.toContain(JWT);
    expect(JSON.stringify(depositError)).not.toContain(JWT);

    await expect(
      client.withdraw({ assetCode: 'USDC', fundingMethod: 'bank_transfer' }, JWT),
    ).rejects.toMatchObject({
      code: StellarErrorCode.NOT_AUTHORIZED,
      anchorError: {
        code: 'customer_info_status',
        status: 'pending',
        moreInfoUrl: 'https://anchor.example/kyc/1',
        eta: 120,
      },
    });

    for (const call of fetchMock.mock.calls) {
      expect(auth(call[1] as RequestInit)).toBe(`Bearer ${JWT}`);
    }
  });

  it('maps HTTP errors and network failures through the shared error mapper', async () => {
    const fetchMock = mockFetch(
      jsonResponse({ error: 'bad_request', message: 'Invalid asset' }, 400),
      jsonResponse({ error: 'forbidden' }, 403),
      jsonResponse({ error: 'unavailable' }, 503),
      jsonResponse({ error: 'timeout' }, 504),
      jsonResponse({ error: 'rate_limit' }, 429, { 'Retry-After': '3' }),
    );
    const client = new Sep6Client({ baseUrl: ANCHOR, fetch: asFetch(fetchMock) });

    await expect(client.getInfo()).rejects.toMatchObject({
      code: StellarErrorCode.INVALID_INPUT,
      anchorError: { code: 'bad_request', message: 'Invalid asset' },
    });
    await expect(client.getInfo()).rejects.toMatchObject({
      code: StellarErrorCode.NOT_AUTHORIZED,
      anchorError: { code: 'forbidden' },
    });
    await expect(client.getInfo()).rejects.toMatchObject({
      code: StellarErrorCode.NETWORK_UNAVAILABLE,
      isRetryable: true,
    });
    await expect(client.getInfo()).rejects.toMatchObject({
      code: StellarErrorCode.NETWORK_TIMEOUT,
      isRetryable: true,
    });
    await expect(client.getInfo()).rejects.toMatchObject({
      code: StellarErrorCode.RATE_LIMITED,
      isRetryable: true,
      retryAfterMs: 3000,
    });

    const failedFetch = vi.fn(async () => {
      throw Object.assign(new Error('getaddrinfo ENOTFOUND anchor.example'), {
        code: 'ENOTFOUND',
      });
    });
    const networkClient = new Sep6Client({ baseUrl: ANCHOR, fetch: asFetch(failedFetch) });
    await expect(networkClient.getInfo()).rejects.toMatchObject({
      code: StellarErrorCode.NETWORK_UNAVAILABLE,
      isRetryable: true,
    });
  });

  it('polls until terminal, emits status changes, and cleans up listeners on abort', async () => {
    const fetchMock = mockFetch(
      jsonResponse({ transaction: { id: 'tx-1', status: 'pending_anchor' } }),
      jsonResponse({ transaction: { id: 'tx-1', status: 'pending_user_transfer_start' } }),
      jsonResponse({ transaction: { id: 'tx-1', status: 'pending_user_transfer_start' } }),
      jsonResponse({ transaction: { id: 'tx-1', status: 'completed' } }),
    );
    const client = new Sep6Client({ baseUrl: ANCHOR, fetch: asFetch(fetchMock) });
    const statuses: string[] = [];
    const result = await client.pollTransaction(
      'tx-1',
      {
        pollIntervalMs: 0,
        maxAttempts: 10,
        onStatusChange: (transaction) => statuses.push(transaction.status),
      },
      JWT,
    );
    expect(result.status).toBe('completed');
    expect(statuses).toEqual(['pending_anchor', 'pending_user_transfer_start', 'completed']);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(auth(fetchMock.mock.calls[0]?.[1] as RequestInit)).toBe(`Bearer ${JWT}`);

    const controller = new AbortController();
    const addSpy = vi.spyOn(controller.signal, 'addEventListener');
    const removeSpy = vi.spyOn(controller.signal, 'removeEventListener');
    const abortFetch = mockFetch(
      jsonResponse({ transaction: { id: 'tx-2', status: 'pending_anchor' } }),
    );
    const abortClient = new Sep6Client({ baseUrl: ANCHOR, fetch: asFetch(abortFetch) });
    await expect(
      abortClient.pollTransaction(
        'tx-2',
        {
          pollIntervalMs: 0,
          signal: controller.signal,
          onStatusChange: () => controller.abort(),
        },
        JWT,
      ),
    ).rejects.toMatchObject({ code: StellarErrorCode.ABORTED });
    expect(abortFetch).toHaveBeenCalledTimes(1);
    expect(addSpy).toHaveBeenCalled();
    expect(removeSpy).toHaveBeenCalled();

    const timeoutClient = new Sep6Client({
      baseUrl: ANCHOR,
      fetch: asFetch(
        mockFetch(
          jsonResponse({ transaction: { id: 'tx-3', status: 'pending_anchor' } }),
          jsonResponse({ transaction: { id: 'tx-3', status: 'pending_anchor' } }),
        ),
      ),
    });
    await expect(
      timeoutClient.pollTransaction('tx-3', { pollIntervalMs: 0, maxAttempts: 2 }, JWT),
    ).rejects.toMatchObject({ code: StellarErrorCode.TX_EXPIRED });
  });

  it('validates request parameters before network access', async () => {
    const fetchMock = mockFetch();
    const client = new Sep6Client({ baseUrl: ANCHOR, fetch: asFetch(fetchMock) });
    await expect(
      client.getFee({ operation: 'invalid' as never, assetCode: 'USDC' }),
    ).rejects.toBeInstanceOf(StellarKitError);
    await expect(client.deposit({ assetCode: '' })).rejects.toBeInstanceOf(StellarKitError);
    await expect(
      client.withdraw({ assetCode: 'USDC', fields: null as never }),
    ).rejects.toBeInstanceOf(StellarKitError);
    await expect(client.getTransactions({ limit: 0 }, JWT)).rejects.toBeInstanceOf(StellarKitError);
    await expect(client.getTransactions({ kind: 'other' as never }, JWT)).rejects.toBeInstanceOf(
      StellarKitError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
