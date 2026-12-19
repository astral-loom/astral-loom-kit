[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / mapStellarError

# Function: mapStellarError()

> **mapStellarError**(`error`): [`MappedError`](../interfaces/MappedError.md)

Defined in: [errors/mapper.ts:140](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L140)

Maps a raw Horizon or Stellar SDK / Soroban error to a human-readable message and standard error code.

## Parameters

### error

`any`

Raw Horizon response, SDK error, or thrown value to map.

## Returns

[`MappedError`](../interfaces/MappedError.md)

A mapped error with a stable code, a readable message and the original value.

## Example

```ts
import { mapStellarError, StellarErrorCode } from 'astral-loom-kit';

const mapped = mapStellarError(new Error('op_underfunded'));
console.log(mapped.code === StellarErrorCode.INSUFFICIENT_BALANCE);
```
