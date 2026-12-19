[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep38IndicativePrice

# Interface: Sep38IndicativePrice

Defined in: sep/sep38.ts:207

Response body returned by SEP-38 `GET /price`.

## Example

```ts
import type { Sep38IndicativePrice } from 'astral-loom-kit';

const price: Sep38IndicativePrice = {
  price: '1.00',
  sell_amount: '100',
  buy_amount: '100',
};
```

## Indexable

> \[`key`: `string`\]: `unknown`

Additional anchor-specific fields.

## Properties

### buy\_amount?

> `optional` **buy\_amount?**: `string`

Defined in: sep/sep38.ts:215

Amount of `buy_asset` to be received.

***

### buy\_asset?

> `optional` **buy\_asset?**: `string`

Defined in: sep/sep38.ts:219

Asset being bought.

***

### fee?

> `optional` **fee?**: `unknown`

Defined in: sep/sep38.ts:221

Optional fee breakdown.

***

### price

> **price**: `string`

Defined in: sep/sep38.ts:209

Indicative price for one unit of `buy_asset` in terms of `sell_asset`.

***

### sell\_amount?

> `optional` **sell\_amount?**: `string`

Defined in: sep/sep38.ts:213

Amount of `sell_asset` to be exchanged.

***

### sell\_asset?

> `optional` **sell\_asset?**: `string`

Defined in: sep/sep38.ts:217

Asset being sold.

***

### total\_price?

> `optional` **total\_price?**: `string`

Defined in: sep/sep38.ts:211

Total price including fees.
