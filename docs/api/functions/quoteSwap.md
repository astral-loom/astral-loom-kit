[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / quoteSwap

# Function: quoteSwap()

> **quoteSwap**\<`M`\>(`options`): `Promise`\<[`SwapQuoteResult`](../interfaces/SwapQuoteResult.md)\<`M`\>\>

Defined in: horizon/dex.ts:186

Finds SDEX / AMM paths between two assets and returns quotes ranked by effective rate:
highest destination amount first for `strict-send`, lowest source amount first for
`strict-receive`. Each quote carries `Asset[]` hops and path payment fields.

## Type Parameters

### M

`M` *extends* [`SwapMode`](../type-aliases/SwapMode.md)

## Parameters

### options

[`QuoteSwapOptions`](../interfaces/QuoteSwapOptions.md)\<`M`\>

## Returns

`Promise`\<[`SwapQuoteResult`](../interfaces/SwapQuoteResult.md)\<`M`\>\>
