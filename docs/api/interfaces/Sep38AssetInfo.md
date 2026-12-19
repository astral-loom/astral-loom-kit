[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep38AssetInfo

# Interface: Sep38AssetInfo

Defined in: sep/sep38.ts:124

A single asset entry returned by SEP-38 `GET /info`.

## Example

```ts
import type { Sep38AssetInfo } from 'astral-loom-kit';

const asset: Sep38AssetInfo = {
  asset: 'stellar:USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
};
```

## Indexable

> \[`key`: `string`\]: `unknown`

Additional anchor-specific fields.

## Properties

### asset

> **asset**: `string`

Defined in: sep/sep38.ts:126

Asset identifier in SEP-38 format.

***

### buy\_delivery\_methods?

> `optional` **buy\_delivery\_methods?**: [`Sep38DeliveryMethod`](Sep38DeliveryMethod.md)[]

Defined in: sep/sep38.ts:130

Delivery methods supported when buying this asset.

***

### country\_codes?

> `optional` **country\_codes?**: `string`[]

Defined in: sep/sep38.ts:132

Country codes where the anchor supports this asset.

***

### sell\_delivery\_methods?

> `optional` **sell\_delivery\_methods?**: [`Sep38DeliveryMethod`](Sep38DeliveryMethod.md)[]

Defined in: sep/sep38.ts:128

Delivery methods supported when selling this asset.
