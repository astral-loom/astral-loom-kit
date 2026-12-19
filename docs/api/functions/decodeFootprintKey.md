[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / decodeFootprintKey

# Function: decodeFootprintKey()

> **decodeFootprintKey**(`key`): [`DecodedFootprintKey`](../interfaces/DecodedFootprintKey.md)

Defined in: soroban/footprint-diff.ts:715

Convert a ledger key to its human-readable decoded shape.

## Parameters

### key

`unknown`

Ledger key as an xdr object or base64 string.

## Returns

[`DecodedFootprintKey`](../interfaces/DecodedFootprintKey.md)

The decoded footprint key.

## Example

```ts
import { decodeFootprintKey } from 'astral-loom-kit';

const decoded = decodeFootprintKey(ledgerKey);
console.log(decoded.type);
```
