[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep38PricesParams

# Interface: Sep38PricesParams

Defined in: sep/sep38.ts:22

Parameters accepted by the SEP-38 `GET /prices` endpoint.

Provide either `sell_asset` or `buy_asset`, but not both.

## Example

```ts
import type { Sep38PricesParams } from 'astral-loom-kit';

const params: Sep38PricesParams = {
  sell_asset: 'iso4217:USD',
  sell_amount: '100',
};
```

## Properties

### buy\_amount?

> `optional` **buy\_amount?**: `string`

Defined in: sep/sep38.ts:30

Amount of `buy_asset` to quote.

***

### buy\_asset?

> `optional` **buy\_asset?**: `string`

Defined in: sep/sep38.ts:26

Asset the client wants to buy, in SEP-38 asset identifier format.

***

### buy\_delivery\_method?

> `optional` **buy\_delivery\_method?**: `string`

Defined in: sep/sep38.ts:34

Optional delivery method used to buy the off-chain asset.

***

### country\_code?

> `optional` **country\_code?**: `string`

Defined in: sep/sep38.ts:36

Optional ISO 3166-2 or ISO 3166-1 alpha-2 country code.

***

### sell\_amount?

> `optional` **sell\_amount?**: `string`

Defined in: sep/sep38.ts:28

Amount of `sell_asset` to quote.

***

### sell\_asset?

> `optional` **sell\_asset?**: `string`

Defined in: sep/sep38.ts:24

Asset the client wants to sell, in SEP-38 asset identifier format.

***

### sell\_delivery\_method?

> `optional` **sell\_delivery\_method?**: `string`

Defined in: sep/sep38.ts:32

Optional delivery method used to sell the off-chain asset.
