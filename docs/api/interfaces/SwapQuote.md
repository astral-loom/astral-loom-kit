[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / SwapQuote

# Interface: SwapQuote\<M\>

Defined in: horizon/dex.ts:67

## Type Parameters

### M

`M` *extends* [`SwapMode`](../type-aliases/SwapMode.md) = [`SwapMode`](../type-aliases/SwapMode.md)

## Properties

### destAmount

> **destAmount**: `string`

Defined in: horizon/dex.ts:72

***

### destAsset

> **destAsset**: `Asset`

Defined in: horizon/dex.ts:70

***

### mode

> **mode**: `M`

Defined in: horizon/dex.ts:68

***

### path

> **path**: `Asset`[]

Defined in: horizon/dex.ts:74

Intermediate hops between source and destination (empty for a direct market).

***

### pathPaymentParams

> **pathPaymentParams**: `M` *extends* `"strict-receive"` ? [`StrictReceivePathParams`](../type-aliases/StrictReceivePathParams.md) : [`StrictSendPathParams`](StrictSendPathParams.md)

Defined in: horizon/dex.ts:78

Ready-to-spread path payment fields. Quotes carry no slippage buffer.

***

### rate

> **rate**: `string` \| `null`

Defined in: horizon/dex.ts:76

Destination units received per one source unit, or `null` when the source amount is zero.

***

### sourceAmount

> **sourceAmount**: `string`

Defined in: horizon/dex.ts:71

***

### sourceAsset

> **sourceAsset**: `Asset`

Defined in: horizon/dex.ts:69
