[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / SubscribeContractEventsOptions

# Interface: SubscribeContractEventsOptions

Defined in: soroban/events.ts:19

## Properties

### contractIds?

> `optional` **contractIds?**: `string`[]

Defined in: soroban/events.ts:23

Optional contract IDs to filter events by. Ignored when `filters` is provided.

***

### cursor?

> `optional` **cursor?**: `string`

Defined in: soroban/events.ts:29

Pagination cursor to resume from. Takes precedence over `startLedger`.

***

### filters?

> `optional` **filters?**: `EventFilter`[]

Defined in: soroban/events.ts:25

Optional raw Soroban RPC event filters.

***

### limit?

> `optional` **limit?**: `number`

Defined in: soroban/events.ts:31

Maximum number of events to request per poll. Defaults to 100.

***

### network

> **network**: [`NetworkName`](../type-aliases/NetworkName.md)

Defined in: soroban/events.ts:21

Stellar network to poll for contract events.

***

### onError?

> `optional` **onError?**: (`error`) => `void`

Defined in: soroban/events.ts:43

Called with a mapped `StellarKitError` when a poll or decode fails.

#### Parameters

##### error

[`StellarKitError`](../classes/StellarKitError.md)

#### Returns

`void`

***

### onEvent?

> `optional` **onEvent?**: (`event`) => `void`

Defined in: soroban/events.ts:41

Called for each decoded event.

#### Parameters

##### event

[`DecodedContractEvent`](DecodedContractEvent.md)

#### Returns

`void`

***

### pollIntervalMs?

> `optional` **pollIntervalMs?**: `number`

Defined in: soroban/events.ts:33

Delay between polls in milliseconds. Defaults to 1500ms.

***

### rpcUrl?

> `optional` **rpcUrl?**: `string`

Defined in: soroban/events.ts:35

Optional custom Soroban RPC URL override.

***

### server?

> `optional` **server?**: `RpcServer`

Defined in: soroban/events.ts:37

Optional pre-configured Soroban RPC server.

***

### signal?

> `optional` **signal?**: `AbortSignal`

Defined in: soroban/events.ts:39

Optional abort signal that stops the subscription.

***

### startLedger?

> `optional` **startLedger?**: `number`

Defined in: soroban/events.ts:27

Ledger to start reading from when no `cursor` is supplied. Defaults to the latest ledger.
