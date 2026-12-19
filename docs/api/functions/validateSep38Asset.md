[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / validateSep38Asset

# Function: validateSep38Asset()

> **validateSep38Asset**(`asset`): `string`

Defined in: sep/sep38.ts:321

Validate a SEP-38 asset identifier and return it unchanged.

## Parameters

### asset

`string`

Asset identifier to validate.

## Returns

`string`

The same asset identifier.

## Throws

When the asset identifier is not valid SEP-38 syntax.

## Example

```ts
import { validateSep38Asset } from 'astral-loom-kit';

validateSep38Asset('iso4217:USD');
```
