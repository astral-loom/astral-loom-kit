import type { Asset, Horizon } from '@stellar/stellar-sdk';
import { mapStellarError, StellarErrorCode, StellarKitError } from '../errors/mapper';
import type { NetworkName } from '../network/config';
import type { BuildPathPaymentParams } from '../transactions/helpers';
import { formatTokenAmount, isValidStellarAmount, xlmToStroops } from '../utils/amounts';
import { assertAsset, assertValidLimit, resolveHorizonServer, toSdkAsset } from './shared';

export interface OrderbookLevel {
  /** Price in units of the counter asset per one unit of the base asset. */
  price: string;
  /** Amount of the base asset available at this price. */
  amount: string;
}

export interface OrderbookSnapshot {
  base: Asset;
  counter: Asset;
  bids: OrderbookLevel[];
  asks: OrderbookLevel[];
  /** Highest bid price, or `null` when there are no bids. */
  bestBid: string | null;
  /** Lowest ask price, or `null` when there are no asks. */
  bestAsk: string | null;
  /** Exact midpoint of best bid and ask, or `null` when either side is empty. */
  midPrice: string | null;
  /** `(bestAsk - bestBid) / midPrice` in basis points (2 decimals), or `null` when undefined. */
  spreadBps: number | null;
}

export interface FetchOrderbookOptions {
  baseAsset: Asset;
  counterAsset: Asset;
  network: NetworkName;
  /** Price levels per side (1 to 200, default 20). */
  limit?: number;
  horizonUrl?: string;
  server?: Horizon.Server;
}

export type SwapMode = 'strict-send' | 'strict-receive';

/** Fields of `buildPathPayment()` (strict receive) filled in from a quote. */
export type StrictReceivePathParams = Pick<
  BuildPathPaymentParams,
  | 'sendAssetCode'
  | 'sendAssetIssuer'
  | 'sendMax'
  | 'destAssetCode'
  | 'destAssetIssuer'
  | 'destAmount'
> & { path: Asset[] };

/**
 * Fields for a strict-send path payment, named after `Operation.pathPaymentStrictSend`
 * (`sendAmount`, `destMin`) and using the same asset code/issuer style as `buildPathPayment()`.
 */
export interface StrictSendPathParams {
  sendAssetCode: string;
  sendAssetIssuer?: string;
  sendAmount: string;
  destAssetCode: string;
  destAssetIssuer?: string;
  destMin: string;
  path: Asset[];
}

export interface SwapQuote<M extends SwapMode = SwapMode> {
  mode: M;
  sourceAsset: Asset;
  destAsset: Asset;
  sourceAmount: string;
  destAmount: string;
  /** Intermediate hops between source and destination (empty for a direct market). */
  path: Asset[];
  /** Destination units received per one source unit, or `null` when the source amount is zero. */
  rate: string | null;
  /** Ready-to-spread path payment fields. Quotes carry no slippage buffer. */
  pathPaymentParams: M extends 'strict-receive' ? StrictReceivePathParams : StrictSendPathParams;
}

export interface SwapQuoteResult<M extends SwapMode = SwapMode> {
  mode: M;
  /** Quotes ranked best first. */
  quotes: SwapQuote<M>[];
  best: SwapQuote<M> | null;
}

export interface QuoteSwapOptions<M extends SwapMode = SwapMode> {
  mode: M;
  sourceAsset: Asset;
  destAsset: Asset;
  /** Source amount for `strict-send`, destination amount for `strict-receive`. */
  amount: string;
  network: NetworkName;
  horizonUrl?: string;
  server?: Horizon.Server;
}

interface RawLevel {
  price: string;
  amount: string;
}

interface RawPathRecord {
  source_amount: string;
  destination_amount: string;
  path?: Array<{ asset_type: string; asset_code?: string; asset_issuer?: string }>;
}

function assertDistinctPair(a: Asset, b: Asset, labelA: string, labelB: string): void {
  if (a.equals(b)) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `${labelA} and ${labelB} must be different assets.`,
    );
  }
}

function toStroops(value: string): bigint {
  return xlmToStroops(value);
}

function roundHalfUpDiv(numerator: bigint, denominator: bigint): bigint {
  return (numerator * 2n + denominator) / (denominator * 2n);
}

/**
 * Fetches SDEX orderbook depth for `baseAsset` priced in `counterAsset`, and derives
 * best bid/ask, exact mid price and spread using integer stroop arithmetic.
 */
export async function fetchOrderbook(options: FetchOrderbookOptions): Promise<OrderbookSnapshot> {
  const { network, limit = 20, horizonUrl, server } = options;
  const base = assertAsset(options.baseAsset, 'baseAsset');
  const counter = assertAsset(options.counterAsset, 'counterAsset');
  assertDistinctPair(base, counter, 'baseAsset', 'counterAsset');
  assertValidLimit(limit);

  let raw: { bids?: RawLevel[]; asks?: RawLevel[] };
  try {
    const horizonServer = resolveHorizonServer(network, server, horizonUrl);
    raw = (await horizonServer.orderbook(base, counter).limit(limit).call()) as unknown as {
      bids?: RawLevel[];
      asks?: RawLevel[];
    };
  } catch (error) {
    throw mapStellarError(error);
  }

  const bids = (raw.bids ?? []).map(({ price, amount }) => ({ price, amount }));
  const asks = (raw.asks ?? []).map(({ price, amount }) => ({ price, amount }));
  const bestBid = bids[0]?.price ?? null;
  const bestAsk = asks[0]?.price ?? null;

  let midPrice: string | null = null;
  let spreadBps: number | null = null;
  if (bestBid !== null && bestAsk !== null) {
    const bid = toStroops(bestBid);
    const ask = toStroops(bestAsk);
    const sum = bid + ask;
    // (bid + ask) / 2 at 8 decimals is exact for 7-decimal inputs
    midPrice = formatTokenAmount(sum * 5n, 8);
    if (sum > 0n) {
      // spread / mid * 10_000 = 2 * (ask - bid) / (ask + bid) * 10_000, kept to 2 decimals
      spreadBps = Number(roundHalfUpDiv(2n * (ask - bid) * 10_000n * 100n, sum)) / 100;
    }
  }

  return { base, counter, bids, asks, bestBid, bestAsk, midPrice, spreadBps };
}

function assetCodeFields(
  asset: Asset,
  prefix: 'send' | 'dest',
): Record<string, string | undefined> {
  if (asset.isNative()) {
    return { [`${prefix}AssetCode`]: 'XLM' };
  }
  return { [`${prefix}AssetCode`]: asset.getCode(), [`${prefix}AssetIssuer`]: asset.getIssuer() };
}

/**
 * Finds SDEX / AMM paths between two assets and returns quotes ranked by effective rate:
 * highest destination amount first for `strict-send`, lowest source amount first for
 * `strict-receive`. Each quote carries `Asset[]` hops and path payment fields.
 */
export async function quoteSwap<M extends SwapMode>(
  options: QuoteSwapOptions<M>,
): Promise<SwapQuoteResult<M>> {
  const { mode, amount, network, horizonUrl, server } = options;
  if (mode !== 'strict-send' && mode !== 'strict-receive') {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      `mode must be "strict-send" or "strict-receive" (received ${String(mode)}).`,
    );
  }
  const sourceAsset = assertAsset(options.sourceAsset, 'sourceAsset');
  const destAsset = assertAsset(options.destAsset, 'destAsset');
  assertDistinctPair(sourceAsset, destAsset, 'sourceAsset', 'destAsset');
  if (typeof amount !== 'string' || !isValidStellarAmount(amount.trim())) {
    throw new StellarKitError(
      StellarErrorCode.INVALID_INPUT,
      'amount must be a positive decimal with at most 7 decimal places.',
    );
  }
  const trimmedAmount = amount.trim();

  let records: RawPathRecord[];
  try {
    const horizonServer = resolveHorizonServer(network, server, horizonUrl);
    const builder =
      mode === 'strict-send'
        ? horizonServer.strictSendPaths(sourceAsset, trimmedAmount, [destAsset])
        : horizonServer.strictReceivePaths([sourceAsset], destAsset, trimmedAmount);
    const response = (await builder.call()) as unknown as { records?: RawPathRecord[] };
    records = response.records ?? [];
  } catch (error) {
    throw mapStellarError(error);
  }

  const ranked = records.map((record) => {
    const source = toStroops(record.source_amount);
    const dest = toStroops(record.destination_amount);
    const path = (record.path ?? []).map((hop) =>
      toSdkAsset(hop.asset_type, hop.asset_code, hop.asset_issuer),
    );
    const rate = source > 0n ? formatTokenAmount((dest * 10_000_000n) / source, 7) : null;
    const pathPaymentParams =
      mode === 'strict-receive'
        ? {
            ...assetCodeFields(sourceAsset, 'send'),
            sendMax: record.source_amount,
            ...assetCodeFields(destAsset, 'dest'),
            destAmount: record.destination_amount,
            path,
          }
        : {
            ...assetCodeFields(sourceAsset, 'send'),
            sendAmount: record.source_amount,
            ...assetCodeFields(destAsset, 'dest'),
            destMin: record.destination_amount,
            path,
          };
    const quote = {
      mode,
      sourceAsset,
      destAsset,
      sourceAmount: record.source_amount,
      destAmount: record.destination_amount,
      path,
      rate,
      pathPaymentParams,
    } as SwapQuote<M>;
    return { quote, source, dest };
  });

  ranked.sort((a, b) => {
    // Compare dest/source rates by cross-multiplying to stay in integer arithmetic
    const byRate = b.dest * a.source - a.dest * b.source;
    if (byRate !== 0n) {
      return byRate > 0n ? 1 : -1;
    }
    return a.quote.path.length - b.quote.path.length;
  });

  const quotes = ranked.map((r) => r.quote);
  return { mode, quotes, best: quotes[0] ?? null };
}
