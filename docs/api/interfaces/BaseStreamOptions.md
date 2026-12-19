[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / BaseStreamOptions

# Interface: BaseStreamOptions

Defined in: horizon/streams.ts:68

## Extended by

- [`StreamAccountPaymentsOptions`](StreamAccountPaymentsOptions.md)
- [`StreamLedgersOptions`](StreamLedgersOptions.md)

## Properties

### baseReconnectDelayMs?

> `optional` **baseReconnectDelayMs?**: `number`

Defined in: horizon/streams.ts:74

***

### cursor?

> `optional` **cursor?**: `string`

Defined in: horizon/streams.ts:70

***

### maxReconnectAttempts?

> `optional` **maxReconnectAttempts?**: `number`

Defined in: horizon/streams.ts:73

***

### maxReconnectDelayMs?

> `optional` **maxReconnectDelayMs?**: `number`

Defined in: horizon/streams.ts:75

***

### network

> **network**: [`NetworkName`](../type-aliases/NetworkName.md)

Defined in: horizon/streams.ts:69

***

### onError?

> `optional` **onError?**: (`error`) => `void`

Defined in: horizon/streams.ts:71

#### Parameters

##### error

[`StellarKitError`](../classes/StellarKitError.md)

#### Returns

`void`

***

### server?

> `optional` **server?**: `HorizonServer` \| [`HorizonStreamServerLike`](HorizonStreamServerLike.md)

Defined in: horizon/streams.ts:76

***

### signal?

> `optional` **signal?**: `AbortSignal`

Defined in: horizon/streams.ts:72
