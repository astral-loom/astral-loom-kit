[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / StellarKitError

# Class: StellarKitError

Defined in: errors/mapper.ts:352

Typed Error subclass returned and thrown by Astral Loom Kit helpers.
Preserves `instanceof Error`, stack traces, and structured Stellar error codes.

## Extends

- `Error`

## Implements

- [`MappedError`](../interfaces/MappedError.md)

## Constructors

### Constructor

> **new StellarKitError**(`code`, `message`, `originalError?`, `meta?`): `StellarKitError`

Defined in: errors/mapper.ts:362

#### Parameters

##### code

[`StellarErrorCode`](../enumerations/StellarErrorCode.md)

##### message

`string`

##### originalError?

`unknown`

##### meta?

[`StellarKitErrorMeta`](../interfaces/StellarKitErrorMeta.md)

#### Returns

`StellarKitError`

#### Overrides

`Error.constructor`

## Properties

### anchorError?

> `readonly` `optional` **anchorError?**: [`AnchorErrorMetadata`](../interfaces/AnchorErrorMetadata.md)

Defined in: errors/mapper.ts:360

#### Implementation of

[`MappedError`](../interfaces/MappedError.md).[`anchorError`](../interfaces/MappedError.md#anchorerror)

***

### code

> `readonly` **code**: [`StellarErrorCode`](../enumerations/StellarErrorCode.md)

Defined in: errors/mapper.ts:353

#### Implementation of

[`MappedError`](../interfaces/MappedError.md).[`code`](../interfaces/MappedError.md#code)

***

### isRetryable

> `readonly` **isRetryable**: `boolean`

Defined in: errors/mapper.ts:355

#### Implementation of

[`MappedError`](../interfaces/MappedError.md).[`isRetryable`](../interfaces/MappedError.md#isretryable)

***

### originalError

> `readonly` **originalError**: `unknown`

Defined in: errors/mapper.ts:354

#### Implementation of

[`MappedError`](../interfaces/MappedError.md).[`originalError`](../interfaces/MappedError.md#originalerror)

***

### resultCodes?

> `readonly` `optional` **resultCodes?**: [`HorizonResultCodes`](../interfaces/HorizonResultCodes.md)

Defined in: errors/mapper.ts:356

#### Implementation of

[`MappedError`](../interfaces/MappedError.md).[`resultCodes`](../interfaces/MappedError.md#resultcodes)

***

### retryAfterMs?

> `readonly` `optional` **retryAfterMs?**: `number`

Defined in: errors/mapper.ts:357

#### Implementation of

[`MappedError`](../interfaces/MappedError.md).[`retryAfterMs`](../interfaces/MappedError.md#retryafterms)

***

### sorobanError?

> `readonly` `optional` **sorobanError?**: [`ParsedSorobanError`](../interfaces/ParsedSorobanError.md)

Defined in: errors/mapper.ts:359

#### Implementation of

[`MappedError`](../interfaces/MappedError.md).[`sorobanError`](../interfaces/MappedError.md#sorobanerror)

***

### suggestedAction

> `readonly` **suggestedAction**: `string`

Defined in: errors/mapper.ts:358

#### Implementation of

[`MappedError`](../interfaces/MappedError.md).[`suggestedAction`](../interfaces/MappedError.md#suggestedaction)

## Methods

### toJSON()

> **toJSON**(): [`SerializedStellarKitError`](../interfaces/SerializedStellarKitError.md)

Defined in: errors/mapper.ts:422

Returns a structured, log-safe representation excluding `originalError`
(preventing circular-reference crashes and accidental secret leakage).

#### Returns

[`SerializedStellarKitError`](../interfaces/SerializedStellarKitError.md)

***

### toSafeString()

> **toSafeString**(): `string`

Defined in: errors/mapper.ts:436

Returns a single-line JSON string safe for structured log aggregators.

#### Returns

`string`

***

### from()

> `static` **from**(`error`): `StellarKitError`

Defined in: errors/mapper.ts:413

Convert any thrown value into a `StellarKitError`.

Existing `StellarKitError` instances are returned unchanged. Other values
are mapped through `mapStellarError`.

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

Defined in: errors/mapper.ts:400

Build a `StellarKitError` from an object that already has a mapped shape.

#### Parameters

##### mapped

[`MappedError`](../interfaces/MappedError.md)

The mapped error object to convert.

#### Returns

`StellarKitError`

A new `StellarKitError` instance.
