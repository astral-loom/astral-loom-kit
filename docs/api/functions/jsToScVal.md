[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / jsToScVal

# Function: jsToScVal()

> **jsToScVal**(`val`): `ScVal`

Defined in: [soroban/helpers.ts:107](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/soroban/helpers.ts#L107)

Helper to convert common JS types to ScVal.

## Parameters

### val

`unknown`

JavaScript value to encode as an ScVal.

## Returns

`ScVal`

The encoded ScVal value.

## Example

```ts
import { jsToScVal } from 'astral-loom-kit';

const value = jsToScVal(42);
console.log(value.type); // 'scvI32'
```
