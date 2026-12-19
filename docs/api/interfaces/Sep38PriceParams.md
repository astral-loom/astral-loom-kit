[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep38PriceParams

# Interface: Sep38PriceParams

Defined in: sep/sep38.ts:53

Parameters accepted by the SEP-38 `GET /price` and `POST /quote` endpoints.

## Example

```ts
import type { Sep38PriceParams } from 'astral-loom-kit';

const params: Sep38PriceParams = {
  sell_asset: 'iso4217:USD',
  buy_asset: 'stellar:USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  sell_amount: '100',
};
```

## Extended by

- [`Sep38QuoteParams`](Sep38QuoteParams.md)

## Properties

### buy\_amount?

> `optional` **buy\_amount?**: `string`

Defined in: sep/sep38.ts:61

Amount of `buy_asset` to buy. Provide this or `sell_amount`, not both.

***

### buy\_asset

> **buy\_asset**: `string`

Defined in: sep/sep38.ts:57

Asset the client wants to buy, in SEP-38 asset identifier format.

***

### buy\_delivery\_method?

> `optional` **buy\_delivery\_method?**: `string`

Defined in: sep/sep38.ts:65

Optional delivery method used to buy the off-chain asset.

***

### context?

> `optional` **context?**: `string`

Defined in: sep/sep38.ts:69

Optional context for the quote, such as `sep6`, `sep24` or `sep31`.

***

### country\_code?

> `optional` **country\_code?**: `string`

Defined in: sep/sep38.ts:67

Optional ISO 3166-2 or ISO 3166-1 alpha-2 country code.

***

### sell\_amount?

> `optional` **sell\_amount?**: `string`

Defined in: sep/sep38.ts:59

Amount of `sell_asset` to exchange. Provide this or `buy_amount`, not both.

***

### sell\_asset

> **sell\_asset**: `string`

Defined in: sep/sep38.ts:55

Asset the client wants to sell, in SEP-38 asset identifier format.

***

### sell\_delivery\_method?

> `optional` **sell\_delivery\_method?**: `string`

Defined in: sep/sep38.ts:63

Optional delivery method used to sell the off-chain asset.
