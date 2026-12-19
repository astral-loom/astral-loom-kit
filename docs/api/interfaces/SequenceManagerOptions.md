[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / SequenceManagerOptions

# Interface: SequenceManagerOptions

Defined in: transactions/channel-pool.ts:5

## Properties

### allowHttp?

> `optional` **allowHttp?**: `boolean`

Defined in: transactions/channel-pool.ts:11

Explicitly allow plain HTTP Horizon endpoints (defaults to false).

***

### fetchSequence?

> `optional` **fetchSequence?**: (`publicKey`) => `string` \| `Promise`\<`string`\>

Defined in: transactions/channel-pool.ts:15

Optional custom loader used to fetch the current account sequence.

#### Parameters

##### publicKey

`string`

#### Returns

`string` \| `Promise`\<`string`\>

***

### horizonUrl?

> `optional` **horizonUrl?**: `string`

Defined in: transactions/channel-pool.ts:9

Optional Horizon URL override.

***

### network?

> `optional` **network?**: [`NetworkName`](../type-aliases/NetworkName.md)

Defined in: transactions/channel-pool.ts:7

Network used to load account sequences when `fetchSequence` is not provided.

***

### server?

> `optional` **server?**: `HorizonServer`

Defined in: transactions/channel-pool.ts:13

Optional preconfigured Horizon server.
