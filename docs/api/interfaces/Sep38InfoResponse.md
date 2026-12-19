[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep38InfoResponse

# Interface: Sep38InfoResponse

Defined in: sep/sep38.ts:147

Response body returned by SEP-38 `GET /info`.

## Example

```ts
import type { Sep38InfoResponse } from 'astral-loom-kit';

const info: Sep38InfoResponse = { assets: [] };
```

## Properties

### assets

> **assets**: [`Sep38AssetInfo`](Sep38AssetInfo.md)[]

Defined in: sep/sep38.ts:149

Assets that the anchor supports for exchange quotes.
