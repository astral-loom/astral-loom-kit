import { describe, it, expect, vi } from 'vitest';
import { Keypair, type Horizon } from '@stellar/stellar-sdk';
import { fetchTransactionHistory } from './history';
import { StellarErrorCode, StellarKitError } from '../errors/mapper';
import * as rootExports from '../index';

const ME = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1)).publicKey();
const ALICE = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2)).publicKey();
const ISSUER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 3)).publicKey();

interface MockCalls {
  forAccount?: string;
  limit?: number;
  order?: string;
  cursor?: string;
  includeFailed?: boolean;
}

function base(id: string, type: string, extra: Record<string, unknown>) {
  return {
    id,
    paging_token: `${id}-token`,
    type,
    type_i: 0,
    source_account: ME,
    transaction_hash: `hash-${id}`,
    transaction_successful: true,
    created_at: '2026-12-01T10:00:00Z',
    _links: { self: { href: `https://horizon.example/operations/${id}` } },
    ...extra,
  };
}

function mockServer(pages: unknown[][] | Error | object, calls: MockCalls[] = []) {
  let pageIndex = 0;
  const server = {
    operations: () => {
      const recorded: MockCalls = {};
      calls.push(recorded);
      const builder = {
        forAccount: (id: string) => {
          recorded.forAccount = id;
          return builder;
        },
        limit: (n: number) => {
          recorded.limit = n;
          return builder;
        },
        order: (o: string) => {
          recorded.order = o;
          return builder;
        },
        cursor: (c: string) => {
          recorded.cursor = c;
          return builder;
        },
        includeFailed: (v: boolean) => {
          recorded.includeFailed = v;
          return builder;
        },
        call: vi.fn(async () => {
          if (!Array.isArray(pages)) {
            throw pages;
          }
          const records = pages[pageIndex] ?? [];
          pageIndex += 1;
          return { records, next: vi.fn(), prev: vi.fn() };
        }),
      };
      return builder;
    },
  };
  return server as unknown as Horizon.Server;
}

describe('fetchTransactionHistory', () => {
  it('classifies incoming and outgoing payments with normalized fields', async () => {
    const server = mockServer([
      [
        base('1', 'payment', {
          from: ALICE,
          to: ME,
          asset_type: 'native',
          amount: '10.0000000',
        }),
        base('2', 'payment', {
          from: ME,
          to: ALICE,
          asset_type: 'credit_alphanum4',
          asset_code: 'USDC',
          asset_issuer: ISSUER,
          amount: '5.5000000',
        }),
        base('3', 'payment', { from: ME, to: ME, asset_type: 'native', amount: '1.0000000' }),
      ],
    ]);

    const page = await fetchTransactionHistory({ publicKey: ME, network: 'testnet', server });

    expect(page.records).toEqual([
      {
        id: '1',
        pagingToken: '1-token',
        type: 'payment',
        txHash: 'hash-1',
        direction: 'in',
        asset: 'native',
        amount: '10.0000000',
        counterparty: ALICE,
        createdAt: '2026-12-01T10:00:00Z',
        successful: true,
      },
      {
        id: '2',
        pagingToken: '2-token',
        type: 'payment',
        txHash: 'hash-2',
        direction: 'out',
        asset: `USDC:${ISSUER}`,
        amount: '5.5000000',
        counterparty: ALICE,
        createdAt: '2026-12-01T10:00:00Z',
        successful: true,
      },
      expect.objectContaining({ id: '3', direction: 'neutral', counterparty: ME }),
    ]);
    // No Horizon HAL internals leak into normalized records
    for (const record of page.records) {
      expect(record).not.toHaveProperty('_links');
      expect(record).not.toHaveProperty('paging_token');
    }
  });

  it('classifies path payments, using the received leg for incoming and the sent leg for outgoing', async () => {
    const server = mockServer([
      [
        base('10', 'path_payment_strict_receive', {
          from: ALICE,
          to: ME,
          asset_type: 'credit_alphanum4',
          asset_code: 'USDC',
          asset_issuer: ISSUER,
          amount: '20.0000000',
          source_asset_type: 'native',
          source_amount: '100.0000000',
        }),
        base('11', 'path_payment_strict_send', {
          from: ME,
          to: ALICE,
          asset_type: 'credit_alphanum4',
          asset_code: 'USDC',
          asset_issuer: ISSUER,
          amount: '19.0000000',
          source_asset_type: 'native',
          source_amount: '95.0000000',
        }),
      ],
    ]);

    const { records } = await fetchTransactionHistory({
      publicKey: ME,
      network: 'testnet',
      server,
    });

    expect(records[0]).toMatchObject({
      type: 'path_payment_strict_receive',
      direction: 'in',
      asset: `USDC:${ISSUER}`,
      amount: '20.0000000',
      counterparty: ALICE,
    });
    expect(records[1]).toMatchObject({
      type: 'path_payment_strict_send',
      direction: 'out',
      asset: 'native',
      amount: '95.0000000',
      counterparty: ALICE,
    });
  });

  it('classifies account creation in both directions', async () => {
    const server = mockServer([
      [
        base('20', 'create_account', {
          funder: ALICE,
          account: ME,
          starting_balance: '2.0000000',
        }),
        base('21', 'create_account', {
          funder: ME,
          account: ALICE,
          starting_balance: '5.0000000',
        }),
      ],
    ]);

    const { records } = await fetchTransactionHistory({
      publicKey: ME,
      network: 'testnet',
      server,
    });

    expect(records[0]).toMatchObject({
      direction: 'in',
      asset: 'native',
      amount: '2.0000000',
      counterparty: ALICE,
    });
    expect(records[1]).toMatchObject({
      direction: 'out',
      asset: 'native',
      amount: '5.0000000',
      counterparty: ALICE,
    });
  });

  it('classifies Soroban invocations from asset balance changes', async () => {
    const CONTRACT = 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC';
    const server = mockServer([
      [
        base('30', 'invoke_host_function', {
          function: 'HostFunctionTypeHostFunctionTypeInvokeContract',
          asset_balance_changes: [
            {
              asset_type: 'credit_alphanum4',
              asset_code: 'USDC',
              asset_issuer: ISSUER,
              type: 'transfer',
              from: CONTRACT,
              to: ME,
              amount: '3.0000000',
            },
          ],
        }),
        base('31', 'invoke_host_function', {
          function: 'HostFunctionTypeHostFunctionTypeInvokeContract',
          asset_balance_changes: [
            {
              asset_type: 'native',
              type: 'transfer',
              from: ME,
              to: CONTRACT,
              amount: '1.0000000',
            },
          ],
        }),
        base('32', 'invoke_host_function', {
          function: 'HostFunctionTypeHostFunctionTypeInvokeContract',
        }),
      ],
    ]);

    const { records } = await fetchTransactionHistory({
      publicKey: ME,
      network: 'testnet',
      server,
    });

    expect(records[0]).toMatchObject({
      type: 'invoke_host_function',
      direction: 'in',
      asset: `USDC:${ISSUER}`,
      amount: '3.0000000',
      counterparty: CONTRACT,
    });
    expect(records[1]).toMatchObject({
      direction: 'out',
      asset: 'native',
      amount: '1.0000000',
      counterparty: CONTRACT,
    });
    expect(records[2]).toMatchObject({
      direction: 'neutral',
      asset: null,
      amount: null,
      counterparty: null,
    });
  });

  it('classifies change_trust as neutral with the trustline asset and issuer', async () => {
    const server = mockServer([
      [
        base('40', 'change_trust', {
          trustor: ME,
          trustee: ISSUER,
          asset_type: 'credit_alphanum4',
          asset_code: 'USDC',
          asset_issuer: ISSUER,
          limit: '1000.0000000',
        }),
      ],
    ]);

    const { records } = await fetchTransactionHistory({
      publicKey: ME,
      network: 'testnet',
      server,
    });
    expect(records[0]).toMatchObject({
      type: 'change_trust',
      direction: 'neutral',
      asset: `USDC:${ISSUER}`,
      amount: null,
      counterparty: ISSUER,
    });
  });

  it('skips unsupported operation types and honours the types filter', async () => {
    const page = [
      base('50', 'manage_sell_offer', { amount: '1.0000000' }),
      base('51', 'payment', { from: ALICE, to: ME, asset_type: 'native', amount: '1.0000000' }),
      base('52', 'create_account', { funder: ALICE, account: ME, starting_balance: '1.0000000' }),
    ];

    const all = await fetchTransactionHistory({
      publicKey: ME,
      network: 'testnet',
      server: mockServer([page]),
    });
    expect(all.records.map((r) => r.id)).toEqual(['51', '52']);

    const onlyCreate = await fetchTransactionHistory({
      publicKey: ME,
      network: 'testnet',
      server: mockServer([page]),
      types: ['create_account'],
    });
    expect(onlyCreate.records.map((r) => r.id)).toEqual(['52']);
    // Cursor still advances past filtered-out records
    expect(onlyCreate.nextCursor).toBe('52-token');
  });

  it('passes limit, order, cursor and includeFailed to Horizon and paginates with fetchNext', async () => {
    const calls: MockCalls[] = [];
    const server = mockServer(
      [
        [
          base('60', 'payment', { from: ALICE, to: ME, asset_type: 'native', amount: '1.0000000' }),
          base('61', 'payment', { from: ALICE, to: ME, asset_type: 'native', amount: '2.0000000' }),
        ],
        [base('62', 'payment', { from: ALICE, to: ME, asset_type: 'native', amount: '3.0000000' })],
      ],
      calls,
    );

    const first = await fetchTransactionHistory({
      publicKey: ME,
      network: 'testnet',
      server,
      limit: 2,
      order: 'asc',
      cursor: '59-token',
    });

    expect(calls[0]).toEqual({
      forAccount: ME,
      limit: 2,
      order: 'asc',
      cursor: '59-token',
      includeFailed: false,
    });
    expect(first.records.map((r) => r.id)).toEqual(['60', '61']);
    expect(first.nextCursor).toBe('61-token');
    expect(first.hasMore).toBe(true);

    const second = await first.fetchNext();
    expect(calls[1]).toMatchObject({ cursor: '61-token', limit: 2, order: 'asc' });
    expect(second.records.map((r) => r.id)).toEqual(['62']);
    expect(second.nextCursor).toBe('62-token');
    expect(second.hasMore).toBe(false);

    const third = await second.fetchNext();
    expect(calls).toHaveLength(2);
    expect(third).toMatchObject({ records: [], nextCursor: '62-token', hasMore: false });
  });

  it('defaults to desc order, limit 20 and omits the cursor when none is given', async () => {
    const calls: MockCalls[] = [];
    const page = await fetchTransactionHistory({
      publicKey: ME,
      network: 'testnet',
      server: mockServer([[]], calls),
    });
    expect(calls[0]).toEqual({ forAccount: ME, limit: 20, order: 'desc', includeFailed: false });
    expect(page).toMatchObject({ records: [], nextCursor: null, hasMore: false });
  });

  it('returns an empty page when Horizon reports the account as not found (404)', async () => {
    const page = await fetchTransactionHistory({
      publicKey: ME,
      network: 'testnet',
      server: mockServer({ response: { status: 404, data: { status: 404 } } }),
    });
    expect(page).toMatchObject({ records: [], nextCursor: null, hasMore: false });
  });

  it('rejects invalid input with INVALID_INPUT before calling Horizon', async () => {
    const calls: MockCalls[] = [];
    const server = mockServer([[]], calls);

    await expect(
      fetchTransactionHistory({ publicKey: 'GBAD', network: 'testnet', server }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
    await expect(
      fetchTransactionHistory({ publicKey: ME, network: 'testnet', server, limit: 0 }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
    await expect(
      fetchTransactionHistory({ publicKey: ME, network: 'testnet', server, limit: 201 }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
    await expect(
      fetchTransactionHistory({
        publicKey: ME,
        network: 'testnet',
        server,
        order: 'sideways' as 'asc',
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
    await expect(
      fetchTransactionHistory({
        publicKey: ME,
        network: 'testnet',
        server,
        types: ['manage_sell_offer' as 'payment'],
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
    expect(calls).toHaveLength(0);
  });

  it('maps Horizon transport failures through mapStellarError', async () => {
    const rateLimited = fetchTransactionHistory({
      publicKey: ME,
      network: 'testnet',
      server: mockServer({ response: { status: 429, headers: { 'retry-after': '2' } } }),
    });
    await expect(rateLimited).rejects.toBeInstanceOf(StellarKitError);
    await expect(rateLimited).rejects.toMatchObject({
      code: StellarErrorCode.RATE_LIMITED,
      retryAfterMs: 2000,
    });

    await expect(
      fetchTransactionHistory({
        publicKey: ME,
        network: 'testnet',
        server: mockServer({ response: { status: 503 } }),
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.NETWORK_UNAVAILABLE, isRetryable: true });
  });

  it('rejects an insecure horizonUrl override with a StellarKitError', async () => {
    await expect(
      fetchTransactionHistory({
        publicKey: ME,
        network: 'testnet',
        horizonUrl: 'http://insecure.example',
      }),
    ).rejects.toBeInstanceOf(StellarKitError);
  });

  it('is exported from the package root', () => {
    expect(rootExports.fetchTransactionHistory).toBe(fetchTransactionHistory);
  });
});
