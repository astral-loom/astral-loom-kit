[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep38Quote

# Interface: Sep38Quote

Defined in: sep/sep38.ts:245

A firm quote returned by SEP-38 `POST /quote` or `GET /quote/:id`.

## Example

```ts
import { isQuoteExpired, type Sep38Quote } from 'astral-loom-kit';

const quote: Sep38Quote = {
  id: 'quote-1',
  expires_at: '2030-01-01T00:00:00Z',
  price: '1.00',
  sell_asset: 'iso4217:USD',
  sell_amount: '100',
  buy_asset: 'stellar:native',
  buy_amount: '100',
};
console.log(isQuoteExpired(quote));
```

## Indexable

> \[`key`: `string`\]: `unknown`

Additional anchor-specific fields.

## Properties

### buy\_amount

> **buy\_amount**: `string`

Defined in: sep/sep38.ts:261

Amount of `buy_asset` to receive.

***

### buy\_asset

> **buy\_asset**: `string`

Defined in: sep/sep38.ts:259

Asset the client wants to buy.

***

### expires\_at

> **expires\_at**: `string`

Defined in: sep/sep38.ts:249

UTC ISO 8601 timestamp when the quote expires.

***

### fee?

> `optional` **fee?**: `unknown`

Defined in: sep/sep38.ts:263

Optional fee breakdown.

***

### id

> **id**: `string`

Defined in: sep/sep38.ts:247

Unique identifier for the quote.

***

### price

> **price**: `string`

Defined in: sep/sep38.ts:251

Conversion price for one unit of `buy_asset` in terms of `sell_asset`.

***

### sell\_amount

> **sell\_amount**: `string`

Defined in: sep/sep38.ts:257

Amount of `sell_asset` to exchange.

***

### sell\_asset

> **sell\_asset**: `string`

Defined in: sep/sep38.ts:255

Asset the client wants to sell.

***

### total\_price?

> `optional` **total\_price?**: `string`

Defined in: sep/sep38.ts:253

Total price including fees.
