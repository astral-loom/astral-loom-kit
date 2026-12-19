[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / StreamLedgersOptions

# Interface: StreamLedgersOptions

Defined in: horizon/streams.ts:84

## Extends

- [`BaseStreamOptions`](BaseStreamOptions.md)

## Properties

### baseReconnectDelayMs?

> `optional` **baseReconnectDelayMs?**: `number`

Defined in: horizon/streams.ts:74

#### Inherited from

[`BaseStreamOptions`](BaseStreamOptions.md).[`baseReconnectDelayMs`](BaseStreamOptions.md#basereconnectdelayms)

***

### cursor?

> `optional` **cursor?**: `string`

Defined in: horizon/streams.ts:70

#### Inherited from

[`BaseStreamOptions`](BaseStreamOptions.md).[`cursor`](BaseStreamOptions.md#cursor)

***

### maxReconnectAttempts?

> `optional` **maxReconnectAttempts?**: `number`

Defined in: horizon/streams.ts:73

#### Inherited from

[`BaseStreamOptions`](BaseStreamOptions.md).[`maxReconnectAttempts`](BaseStreamOptions.md#maxreconnectattempts)

***

### maxReconnectDelayMs?

> `optional` **maxReconnectDelayMs?**: `number`

Defined in: horizon/streams.ts:75

#### Inherited from

[`BaseStreamOptions`](BaseStreamOptions.md).[`maxReconnectDelayMs`](BaseStreamOptions.md#maxreconnectdelayms)

***

### network

> **network**: [`NetworkName`](../type-aliases/NetworkName.md)

Defined in: horizon/streams.ts:69

#### Inherited from

[`BaseStreamOptions`](BaseStreamOptions.md).[`network`](BaseStreamOptions.md#network)

***

### onError?

> `optional` **onError?**: (`error`) => `void`

Defined in: horizon/streams.ts:71

#### Parameters

##### error

[`StellarKitError`](../classes/StellarKitError.md)

#### Returns

`void`

#### Inherited from

[`BaseStreamOptions`](BaseStreamOptions.md).[`onError`](BaseStreamOptions.md#onerror)

***

### onLedger

> **onLedger**: (`ledger`) => `void`

Defined in: horizon/streams.ts:85

#### Parameters

##### ledger

[`NormalizedLedger`](NormalizedLedger.md)

#### Returns

`void`

***

### server?

> `optional` **server?**: `HorizonServer` \| [`HorizonStreamServerLike`](HorizonStreamServerLike.md)

Defined in: horizon/streams.ts:76

#### Inherited from

[`BaseStreamOptions`](BaseStreamOptions.md).[`server`](BaseStreamOptions.md#server)

***

### signal?

> `optional` **signal?**: `AbortSignal`

Defined in: horizon/streams.ts:72

#### Inherited from

[`BaseStreamOptions`](BaseStreamOptions.md).[`signal`](BaseStreamOptions.md#signal)
