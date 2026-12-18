import { describe, it, expect, vi } from 'vitest';
import { Asset, Keypair, type Horizon } from '@stellar/stellar-sdk';
import { fetchOrderbook, quoteSwap } from './dex';
import { StellarErrorCode, StellarKitError } from '../errors/mapper';
import { buildPathPayment } from '../transactions/helpers';
import * as rootExports from '../index';

const ISSUER = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 7)).publicKey();
const SOURCE = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 8)).publicKey();
const USDC = new Asset('USDC', ISSUER);
const EURC = new Asset('EURC', ISSUER);
const XLM = Asset.native();

function level(price: string, amount: string) {
  const [n, d] = [Math.round(Number(price) * 1e7), 1e7];
  return { price, amount, price_r: { n, d } };
}

function orderbookServer(
  result: { bids: unknown[]; asks: unknown[] } | object,
  seen: { selling?: Asset; buying?: Asset; limit?: number } = {},
  fail = false,
) {
  return {
    orderbook: (selling: Asset, buying: Asset) => {
      seen.selling = selling;
      seen.buying = buying;
      const builder = {
        limit: (n: number) => {
          seen.limit = n;
          return builder;
        },
        call: vi.fn(async () => {
          if (fail) throw result;
          return { ...result, base: selling, counter: buying };
        }),
      };
      return builder;
    },
  } as unknown as Horizon.Server;
}

function pathRecord(
  sourceAmount: string,
  destAmount: string,
  path: Array<{ asset_type: string; asset_code?: string; asset_issuer?: string }>,
  source: Asset = XLM,
  dest: Asset = USDC,
) {
  const fields = (a: Asset, prefix: string) =>
    a.isNative()
      ? { [`${prefix}_asset_type`]: 'native' }
      : {
          [`${prefix}_asset_type`]: 'credit_alphanum4',
          [`${prefix}_asset_code`]: a.getCode(),
          [`${prefix}_asset_issuer`]: a.getIssuer(),
        };
  return {
    source_amount: sourceAmount,
    destination_amount: destAmount,
    path,
    ...fields(source, 'source'),
    ...fields(dest, 'destination'),
  };
}

function pathServer(records: unknown[] | object, seen: Record<string, unknown[]> = {}) {
  const builder = (key: string) =>
    vi.fn((...args: unknown[]) => {
      seen[key] = args;
      return {
        call: vi.fn(async () => {
          if (!Array.isArray(records)) throw records;
          return { records };
        }),
      };
    });
  return {
    strictSendPaths: builder('strictSendPaths'),
    strictReceivePaths: builder('strictReceivePaths'),
  } as unknown as Horizon.Server;
}

describe('fetchOrderbook', () => {
  it('computes best bid/ask, mid price and spread in basis points', async () => {
    const seen: { selling?: Asset; buying?: Asset; limit?: number } = {};
    const server = orderbookServer(
      {
        bids: [level('0.0990000', '100.0000000'), level('0.0980000', '50.0000000')],
        asks: [level('0.1010000', '80.0000000'), level('0.1020000', '20.0000000')],
      },
      seen,
    );

    const book = await fetchOrderbook({
      baseAsset: XLM,
      counterAsset: USDC,
      network: 'testnet',
      limit: 5,
      server,
    });

    expect(seen.selling!.equals(XLM)).toBe(true);
    expect(seen.buying!.equals(USDC)).toBe(true);
    expect(seen.limit).toBe(5);
    expect(book.bestBid).toBe('0.0990000');
    expect(book.bestAsk).toBe('0.1010000');
    expect(book.midPrice).toBe('0.1');
    expect(book.spreadBps).toBe(200);
    expect(book.bids).toEqual([
      { price: '0.0990000', amount: '100.0000000' },
      { price: '0.0980000', amount: '50.0000000' },
    ]);
    expect(book.asks).toHaveLength(2);
    expect(book.base.equals(XLM)).toBe(true);
    expect(book.counter.equals(USDC)).toBe(true);
  });

  it('keeps sub-stroop mid prices exact and rounds spreadBps to two decimals', async () => {
    const book = await fetchOrderbook({
      baseAsset: XLM,
      counterAsset: USDC,
      network: 'testnet',
      server: orderbookServer({
        bids: [level('0.1234567', '1.0000000')],
        asks: [level('0.1234568', '1.0000000')],
      }),
    });
    expect(book.midPrice).toBe('0.12345675');
    expect(book.spreadBps).toBe(0.01);
  });

  it('handles empty and one-sided orderbooks without dividing by zero', async () => {
    const empty = await fetchOrderbook({
      baseAsset: XLM,
      counterAsset: USDC,
      network: 'testnet',
      server: orderbookServer({ bids: [], asks: [] }),
    });
    expect(empty).toMatchObject({
      bestBid: null,
      bestAsk: null,
      midPrice: null,
      spreadBps: null,
      bids: [],
      asks: [],
    });

    const onlyAsks = await fetchOrderbook({
      baseAsset: XLM,
      counterAsset: USDC,
      network: 'testnet',
      server: orderbookServer({ bids: [], asks: [level('0.1000000', '1.0000000')] }),
    });
    expect(onlyAsks).toMatchObject({
      bestBid: null,
      bestAsk: '0.1000000',
      midPrice: null,
      spreadBps: null,
    });
  });

  it('returns a null spread when both best prices are zero', async () => {
    const book = await fetchOrderbook({
      baseAsset: XLM,
      counterAsset: USDC,
      network: 'testnet',
      server: orderbookServer({
        bids: [level('0.0000000', '1.0000000')],
        asks: [level('0.0000000', '1.0000000')],
      }),
    });
    expect(book.midPrice).toBe('0');
    expect(book.spreadBps).toBeNull();
  });

  it('validates the asset pair and limit before calling Horizon', async () => {
    const seen: { limit?: number } = {};
    const server = orderbookServer({ bids: [], asks: [] }, seen);
    await expect(
      fetchOrderbook({ baseAsset: USDC, counterAsset: USDC, network: 'testnet', server }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
    await expect(
      fetchOrderbook({
        baseAsset: 'XLM' as unknown as Asset,
        counterAsset: USDC,
        network: 'testnet',
        server,
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
    await expect(
      fetchOrderbook({ baseAsset: XLM, counterAsset: USDC, network: 'testnet', server, limit: 0 }),
    ).rejects.toMatchObject({ code: StellarErrorCode.INVALID_INPUT });
    expect(seen.limit).toBeUndefined();
  });

  it('maps Horizon failures through mapStellarError', async () => {
    const result = fetchOrderbook({
      baseAsset: XLM,
      counterAsset: USDC,
      network: 'testnet',
      server: orderbookServer({ response: { status: 504 } }, {}, true),
    });
    await expect(result).rejects.toBeInstanceOf(StellarKitError);
    await expect(result).rejects.toMatchObject({ code: StellarErrorCode.NETWORK_TIMEOUT });
  });
});

describe('quoteSwap', () => {
  it('ranks strict-send quotes by highest destination amount and exposes Asset[] hops', async () => {
    const seen: Record<string, unknown[]> = {};
    const server = pathServer(
      [
        pathRecord('100.0000000', '9.5000000', []),
        pathRecord('100.0000000', '10.2000000', [
          { asset_type: 'credit_alphanum4', asset_code: 'EURC', asset_issuer: ISSUER },
        ]),
        pathRecord('100.0000000', '10.0000000', []),
      ],
      seen,
    );

    const result = await quoteSwap({
      mode: 'strict-send',
      sourceAsset: XLM,
      destAsset: USDC,
      amount: '100',
      network: 'testnet',
      server,
    });

    const [srcArg, amountArg, destArg] = seen.strictSendPaths!;
    expect((srcArg as Asset).equals(XLM)).toBe(true);
    expect(amountArg).toBe('100');
    expect((destArg as Asset[])[0]!.equals(USDC)).toBe(true);

    expect(result.quotes.map((q) => q.destAmount)).toEqual([
      '10.2000000',
      '10.0000000',
      '9.5000000',
    ]);
    expect(result.best).toBe(result.quotes[0]);
    expect(result.best!.rate).toBe('0.102');
    expect(result.best!.path).toHaveLength(1);
    expect(result.best!.path[0]!.equals(EURC)).toBe(true);
    expect(result.best!.pathPaymentParams).toEqual({
      sendAssetCode: 'XLM',
      sendAmount: '100.0000000',
      destAssetCode: 'USDC',
      destAssetIssuer: ISSUER,
      destMin: '10.2000000',
      path: result.best!.path,
    });
  });

  it('ranks strict-receive quotes by lowest source amount, ready for buildPathPayment', async () => {
    const seen: Record<string, unknown[]> = {};
    const server = pathServer(
      [
        pathRecord('52.0000000', '5.0000000', [], XLM, USDC),
        pathRecord('50.0000000', '5.0000000', [{ asset_type: 'native' }], EURC, USDC),
      ].map((r) => ({ ...r, source_asset_type: 'native' })),
      seen,
    );

    const result = await quoteSwap({
      mode: 'strict-receive',
      sourceAsset: XLM,
      destAsset: USDC,
      amount: '5',
      network: 'testnet',
      server,
    });

    const [srcArg, destArg, amountArg] = seen.strictReceivePaths!;
    expect((srcArg as Asset[])[0]!.equals(XLM)).toBe(true);
    expect((destArg as Asset).equals(USDC)).toBe(true);
    expect(amountArg).toBe('5');

    expect(result.quotes.map((q) => q.sourceAmount)).toEqual(['50.0000000', '52.0000000']);
    const best = result.best!;
    expect(best.rate).toBe('0.1');
    expect(best.path[0]!.isNative()).toBe(true);

    const tx = buildPathPayment({
      source: SOURCE,
      sourceSequence: '1',
      network: 'testnet',
      destination: SOURCE,
      ...best.pathPaymentParams,
    });
    const op = tx.operations[0] as unknown as {
      type: string;
      sendMax: string;
      destAmount: string;
      path: Asset[];
    };
    expect(op.type).toBe('pathPaymentStrictReceive');
    expect(op.sendMax).toBe('50.0000000');
    expect(op.destAmount).toBe('5.0000000');
    expect(op.path).toHaveLength(1);
  });

  it('breaks rate ties by fewer hops', async () => {
    const result = await quoteSwap({
      mode: 'strict-send',
      sourceAsset: XLM,
      destAsset: USDC,
      amount: '1',
      network: 'testnet',
      server: pathServer([
        pathRecord('1.0000000', '2.0000000', [
          { asset_type: 'credit_alphanum4', asset_code: 'EURC', asset_issuer: ISSUER },
        ]),
        pathRecord('1.0000000', '2.0000000', []),
      ]),
    });
    expect(result.quotes.map((q) => q.path.length)).toEqual([0, 1]);
  });

  it('returns no quotes and a null best when Horizon finds no paths', async () => {
    const result = await quoteSwap({
      mode: 'strict-receive',
      sourceAsset: XLM,
      destAsset: USDC,
      amount: '1',
      network: 'testnet',
      server: pathServer([]),
    });
    expect(result).toEqual({ mode: 'strict-receive', quotes: [], best: null });
  });

  it('gives a null rate instead of dividing by zero', async () => {
    const result = await quoteSwap({
      mode: 'strict-send',
      sourceAsset: XLM,
      destAsset: USDC,
      amount: '1',
      network: 'testnet',
      server: pathServer([pathRecord('0.0000000', '1.0000000', [])]),
    });
    expect(result.quotes[0]!.rate).toBeNull();
  });

  it('validates mode, assets and amount before calling Horizon', async () => {
    const seen: Record<string, unknown[]> = {};
    const server = pathServer([], seen);
    const base = {
      mode: 'strict-send' as const,
      sourceAsset: XLM,
      destAsset: USDC,
      amount: '1',
      network: 'testnet' as const,
      server,
    };
    for (const bad of [
      { mode: 'market' as 'strict-send' },
      { destAsset: XLM },
      { sourceAsset: undefined as unknown as Asset },
      { amount: '0' },
      { amount: '-1' },
      { amount: 'abc' },
      { amount: '1.12345678' },
    ]) {
      await expect(quoteSwap({ ...base, ...bad })).rejects.toMatchObject({
        code: StellarErrorCode.INVALID_INPUT,
      });
    }
    expect(Object.keys(seen)).toHaveLength(0);
  });

  it('maps Horizon failures through mapStellarError', async () => {
    await expect(
      quoteSwap({
        mode: 'strict-send',
        sourceAsset: XLM,
        destAsset: USDC,
        amount: '1',
        network: 'testnet',
        server: pathServer({ response: { status: 429 } }),
      }),
    ).rejects.toMatchObject({ code: StellarErrorCode.RATE_LIMITED, isRetryable: true });
  });

  it('is exported from the package root', () => {
    expect(rootExports.fetchOrderbook).toBe(fetchOrderbook);
    expect(rootExports.quoteSwap).toBe(quoteSwap);
  });
});
