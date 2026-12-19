[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep38PriceEntry

# Interface: Sep38PriceEntry

Defined in: sep/sep38.ts:162

A price entry returned inside SEP-38 `GET /prices` responses.

## Example

```ts
import type { Sep38PriceEntry } from 'astral-loom-kit';

const entry: Sep38PriceEntry = { asset: 'iso4217:USD', price: '1.00', decimals: 2 };
```

## Indexable

> \[`key`: `string`\]: `unknown`

Additional anchor-specific fields.

## Properties

### asset

> **asset**: `string`

Defined in: sep/sep38.ts:164

Asset identifier in SEP-38 format.

***

### decimals

> **decimals**: `number`

Defined in: sep/sep38.ts:168

Number of decimals needed to represent `asset`.

***

### price

> **price**: `string`

Defined in: sep/sep38.ts:166

Price for one unit of `asset`.
