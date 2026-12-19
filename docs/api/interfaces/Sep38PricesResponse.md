[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep38PricesResponse

# Interface: Sep38PricesResponse

Defined in: sep/sep38.ts:186

Response body returned by SEP-38 `GET /prices`.

At least one of `buy_assets` or `sell_assets` is present depending on the
requested side of the trade.

## Example

```ts
import type { Sep38PricesResponse } from 'astral-loom-kit';

const prices: Sep38PricesResponse = { buy_assets: [] };
```

## Properties

### buy\_assets?

> `optional` **buy\_assets?**: [`Sep38PriceEntry`](Sep38PriceEntry.md)[]

Defined in: sep/sep38.ts:188

Prices for assets the client can buy.

***

### sell\_assets?

> `optional` **sell\_assets?**: [`Sep38PriceEntry`](Sep38PriceEntry.md)[]

Defined in: sep/sep38.ts:190

Prices for assets the client can sell.
