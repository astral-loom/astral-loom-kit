[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / StellarKitError

# Class: StellarKitError

Defined in: [errors/mapper.ts:79](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L79)

Error thrown by Astral Loom Kit helpers. It extends the built-in `Error` and
carries a stable [StellarErrorCode](../enumerations/StellarErrorCode.md) plus the original error value.

## Example

```ts
import { StellarKitError, StellarErrorCode } from 'astral-loom-kit';

try {
  throw new StellarKitError(StellarErrorCode.VALIDATION_ERROR, 'Invalid asset');
} catch (error) {
  if (error instanceof StellarKitError) {
    console.log(error.code, error.message);
  }
}
```

## Extends

- `Error`

## Implements

- [`MappedError`](../interfaces/MappedError.md)

## Constructors

### Constructor

> **new StellarKitError**(`code`, `message`, `originalError?`): `StellarKitError`

Defined in: [errors/mapper.ts:92](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L92)

Create a new `StellarKitError`.

#### Parameters

##### code

[`StellarErrorCode`](../enumerations/StellarErrorCode.md)

Stable error code for the failure.

##### message

`string`

Human-readable explanation of the failure.

##### originalError?

`unknown`

The original error value, if any.

#### Returns

`StellarKitError`

#### Overrides

`Error.constructor`

## Properties

### code

> `readonly` **code**: [`StellarErrorCode`](../enumerations/StellarErrorCode.md)

Defined in: [errors/mapper.ts:81](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L81)

Stable error code for the failure.

#### Implementation of

[`MappedError`](../interfaces/MappedError.md).[`code`](../interfaces/MappedError.md#code)

***

### originalError

> `readonly` **originalError**: `unknown`

Defined in: [errors/mapper.ts:83](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L83)

The original error value before mapping.

#### Implementation of

[`MappedError`](../interfaces/MappedError.md).[`originalError`](../interfaces/MappedError.md#originalerror)

## Methods

### from()

> `static` **from**(`error`): `StellarKitError`

Defined in: [errors/mapper.ts:119](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L119)

Convert any thrown value into a `StellarKitError`.

Existing `StellarKitError` instances are returned unchanged. Other values
are mapped through [mapStellarError](../functions/mapStellarError.md).

#### Parameters

##### error

`unknown`

The value to convert.

#### Returns

`StellarKitError`

A `StellarKitError` instance.

***

### fromMapped()

> `static` **fromMapped**(`mapped`): `StellarKitError`

Defined in: [errors/mapper.ts:106](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/errors/mapper.ts#L106)

Build a `StellarKitError` from an object that already has a mapped shape.

#### Parameters

##### mapped

[`MappedError`](../interfaces/MappedError.md)

The mapped error object to convert.

#### Returns

`StellarKitError`

A new `StellarKitError` instance.
