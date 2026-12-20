[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / ReadContractParams

# Interface: ReadContractParams

Defined in: soroban/helpers.ts:256

## Properties

### args?

> `optional` **args?**: `ScVal`[]

Defined in: soroban/helpers.ts:259

***

### cache?

> `optional` **cache?**: [`LoomRequestCache`](../classes/LoomRequestCache.md)

Defined in: soroban/helpers.ts:265

Optional request cache for deduplicating and caching read-only calls.

***

### cacheTtlMs?

> `optional` **cacheTtlMs?**: `number`

Defined in: soroban/helpers.ts:267

Optional per-call TTL override in milliseconds when `cache` is provided.

***

### contractId

> **contractId**: `string`

Defined in: soroban/helpers.ts:257

***

### hooks?

> `optional` **hooks?**: [`StellarKitHooks`](StellarKitHooks.md)

Defined in: soroban/helpers.ts:271

***

### method

> **method**: `string`

Defined in: soroban/helpers.ts:258

***

### network

> **network**: [`CustomNetworkName`](../type-aliases/CustomNetworkName.md)

Defined in: soroban/helpers.ts:260

***

### rpcUrl?

> `optional` **rpcUrl?**: `string`

Defined in: soroban/helpers.ts:262

***

### server?

> `optional` **server?**: `RpcServer`

Defined in: soroban/helpers.ts:263

***

### signal?

> `optional` **signal?**: `AbortSignal`

Defined in: soroban/helpers.ts:269

Optional AbortSignal to cancel the read-only simulation.

***

### source?

> `optional` **source?**: `string`

Defined in: soroban/helpers.ts:261

***

### timeoutMs?

> `optional` **timeoutMs?**: `number`

Defined in: soroban/helpers.ts:270
