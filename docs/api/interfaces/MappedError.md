[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / MappedError

# Interface: MappedError

Defined in: [errors/mapper.ts:53](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L53)

A mapped Stellar error with a stable code, a human-readable message and the
original value that caused the failure.

## Example

```ts
import { mapStellarError, MappedError } from 'astral-loom-kit';

const mapped: MappedError = mapStellarError(new Error('Bad sequence'));
console.log(mapped.code, mapped.message);
```

## Properties

### code

> **code**: [`StellarErrorCode`](../enumerations/StellarErrorCode.md)

Defined in: [errors/mapper.ts:55](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L55)

Stable error code for the failure.

***

### message

> **message**: `string`

Defined in: [errors/mapper.ts:57](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L57)

Human-readable explanation of the failure.

***

### originalError

> **originalError**: `unknown`

Defined in: [errors/mapper.ts:59](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L59)

The original error value before mapping.
