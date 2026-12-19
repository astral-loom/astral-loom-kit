[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / fetchOrderbook

# Function: fetchOrderbook()

> **fetchOrderbook**(`options`): `Promise`\<[`OrderbookSnapshot`](../interfaces/OrderbookSnapshot.md)\>

Defined in: horizon/dex.ts:131

Fetches SDEX orderbook depth for `baseAsset` priced in `counterAsset`, and derives
best bid/ask, exact mid price and spread using integer stroop arithmetic.

## Parameters

### options

[`FetchOrderbookOptions`](../interfaces/FetchOrderbookOptions.md)

## Returns

`Promise`\<[`OrderbookSnapshot`](../interfaces/OrderbookSnapshot.md)\>
