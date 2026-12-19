[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / ContractEventsSubscription

# Interface: ContractEventsSubscription

Defined in: soroban/events.ts:46

## Methods

### getCursor()

> **getCursor**(): `string` \| `undefined`

Defined in: soroban/events.ts:58

Returns the latest cursor used for pagination, if any.

#### Returns

`string` \| `undefined`

***

### isListening()

> **isListening**(): `boolean`

Defined in: soroban/events.ts:56

Whether the subscription is active and not paused.

#### Returns

`boolean`

***

### isPaused()

> **isPaused**(): `boolean`

Defined in: soroban/events.ts:54

Whether polling is currently paused.

#### Returns

`boolean`

***

### pause()

> **pause**(): `void`

Defined in: soroban/events.ts:50

Stops polling while keeping the current cursor position.

#### Returns

`void`

***

### resume()

> **resume**(): `void`

Defined in: soroban/events.ts:52

Restarts polling from the preserved cursor position.

#### Returns

`void`

***

### unsubscribe()

> **unsubscribe**(): `void`

Defined in: soroban/events.ts:48

Stops polling and releases timers and abort listeners.

#### Returns

`void`
