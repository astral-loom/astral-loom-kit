[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep38QuoteParams

# Interface: Sep38QuoteParams

Defined in: sep/sep38.ts:87

Parameters accepted by the SEP-38 `POST /quote` endpoint.

## Example

```ts
import type { Sep38QuoteParams } from 'astral-loom-kit';

const params: Sep38QuoteParams = {
  sell_asset: 'iso4217:USD',
  buy_asset: 'stellar:native',
  sell_amount: '50',
  context: 'sep6',
};
```

## Extends

- [`Sep38PriceParams`](Sep38PriceParams.md)

## Properties

### buy\_amount?

> `optional` **buy\_amount?**: `string`

Defined in: sep/sep38.ts:61

Amount of `buy_asset` to buy. Provide this or `sell_amount`, not both.

#### Inherited from

[`Sep38PriceParams`](Sep38PriceParams.md).[`buy_amount`](Sep38PriceParams.md#buy_amount)

***

### buy\_asset

> **buy\_asset**: `string`

Defined in: sep/sep38.ts:57

Asset the client wants to buy, in SEP-38 asset identifier format.

#### Inherited from

[`Sep38PriceParams`](Sep38PriceParams.md).[`buy_asset`](Sep38PriceParams.md#buy_asset)

***

### buy\_delivery\_method?

> `optional` **buy\_delivery\_method?**: `string`

Defined in: sep/sep38.ts:65

Optional delivery method used to buy the off-chain asset.

#### Inherited from

[`Sep38PriceParams`](Sep38PriceParams.md).[`buy_delivery_method`](Sep38PriceParams.md#buy_delivery_method)

***

### context?

> `optional` **context?**: `string`

Defined in: sep/sep38.ts:69

Optional context for the quote, such as `sep6`, `sep24` or `sep31`.

#### Inherited from

[`Sep38PriceParams`](Sep38PriceParams.md).[`context`](Sep38PriceParams.md#context)

***

### country\_code?

> `optional` **country\_code?**: `string`

Defined in: sep/sep38.ts:67

Optional ISO 3166-2 or ISO 3166-1 alpha-2 country code.

#### Inherited from

[`Sep38PriceParams`](Sep38PriceParams.md).[`country_code`](Sep38PriceParams.md#country_code)

***

### expire\_after?

> `optional` **expire\_after?**: `string`

Defined in: sep/sep38.ts:89

Optional UTC ISO 8601 timestamp for the earliest acceptable quote expiration.

***

### sell\_amount?

> `optional` **sell\_amount?**: `string`

Defined in: sep/sep38.ts:59

Amount of `sell_asset` to exchange. Provide this or `buy_amount`, not both.

#### Inherited from

[`Sep38PriceParams`](Sep38PriceParams.md).[`sell_amount`](Sep38PriceParams.md#sell_amount)

***

### sell\_asset

> **sell\_asset**: `string`

Defined in: sep/sep38.ts:55

Asset the client wants to sell, in SEP-38 asset identifier format.

#### Inherited from

[`Sep38PriceParams`](Sep38PriceParams.md).[`sell_asset`](Sep38PriceParams.md#sell_asset)

***

### sell\_delivery\_method?

> `optional` **sell\_delivery\_method?**: `string`

Defined in: sep/sep38.ts:63

Optional delivery method used to sell the off-chain asset.

#### Inherited from

[`Sep38PriceParams`](Sep38PriceParams.md).[`sell_delivery_method`](Sep38PriceParams.md#sell_delivery_method)
