[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / OrderbookSnapshot

# Interface: OrderbookSnapshot

Defined in: horizon/dex.ts:15

## Properties

### asks

> **asks**: [`OrderbookLevel`](OrderbookLevel.md)[]

Defined in: horizon/dex.ts:19

***

### base

> **base**: `Asset`

Defined in: horizon/dex.ts:16

***

### bestAsk

> **bestAsk**: `string` \| `null`

Defined in: horizon/dex.ts:23

Lowest ask price, or `null` when there are no asks.

***

### bestBid

> **bestBid**: `string` \| `null`

Defined in: horizon/dex.ts:21

Highest bid price, or `null` when there are no bids.

***

### bids

> **bids**: [`OrderbookLevel`](OrderbookLevel.md)[]

Defined in: horizon/dex.ts:18

***

### counter

> **counter**: `Asset`

Defined in: horizon/dex.ts:17

***

### midPrice

> **midPrice**: `string` \| `null`

Defined in: horizon/dex.ts:25

Exact midpoint of best bid and ask, or `null` when either side is empty.

***

### spreadBps

> **spreadBps**: `number` \| `null`

Defined in: horizon/dex.ts:27

`(bestAsk - bestBid) / midPrice` in basis points (2 decimals), or `null` when undefined.
