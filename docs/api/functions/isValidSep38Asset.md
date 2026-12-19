[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / isValidSep38Asset

# Function: isValidSep38Asset()

> **isValidSep38Asset**(`asset`): `boolean`

Defined in: sep/sep38.ts:300

Check whether a value is a valid SEP-38 asset identifier.

Valid forms are `stellar:<CODE>:<ISSUER>`, `iso4217:<CODE>` and
`stellar:native`.

## Parameters

### asset

`string`

Asset identifier to check.

## Returns

`boolean`

`true` when the identifier uses a supported SEP-38 format.

## Example

```ts
import { isValidSep38Asset } from 'astral-loom-kit';

console.log(isValidSep38Asset('iso4217:USD')); // true
console.log(isValidSep38Asset('stellar:XLM')); // false
```
