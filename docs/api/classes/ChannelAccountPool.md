[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / ChannelAccountPool

# Class: ChannelAccountPool

Defined in: transactions/channel-pool.ts:250

Pool of temporary source accounts ("channel accounts") that can be leased to
submit multiple Stellar transactions in parallel without sequence collisions.
Callers beyond the number of channels queue in FIFO order.

## Constructors

### Constructor

> **new ChannelAccountPool**(`options`): `ChannelAccountPool`

Defined in: transactions/channel-pool.ts:257

#### Parameters

##### options

[`ChannelAccountPoolOptions`](../interfaces/ChannelAccountPoolOptions.md)

#### Returns

`ChannelAccountPool`

## Accessors

### availableCount

#### Get Signature

> **get** **availableCount**(): `number`

Defined in: transactions/channel-pool.ts:310

Number of free channels currently available.

##### Returns

`number`

***

### channelIds

#### Get Signature

> **get** **channelIds**(): `string`[]

Defined in: transactions/channel-pool.ts:320

Returns the ordered list of channel public keys in the pool.

##### Returns

`string`[]

***

### leasedCount

#### Get Signature

> **get** **leasedCount**(): `number`

Defined in: transactions/channel-pool.ts:305

Number of channels currently leased.

##### Returns

`number`

***

### pendingCount

#### Get Signature

> **get** **pendingCount**(): `number`

Defined in: transactions/channel-pool.ts:315

Number of callers waiting in the FIFO queue.

##### Returns

`number`

***

### size

#### Get Signature

> **get** **size**(): `number`

Defined in: transactions/channel-pool.ts:300

Total number of channel accounts in the pool.

##### Returns

`number`

## Methods

### acquire()

> **acquire**(): `Promise`\<[`ChannelLease`](../interfaces/ChannelLease.md)\>

Defined in: transactions/channel-pool.ts:348

Acquires a free channel lease. If all channels are busy, the call waits in
FIFO order until one is released or `leaseTimeoutMs` elapses.

#### Returns

`Promise`\<[`ChannelLease`](../interfaces/ChannelLease.md)\>

***

### release()

> **release**(`lease`, `options?`): `void`

Defined in: transactions/channel-pool.ts:384

Releases a lease back to the pool. Commits the reserved sequence by default;
pass `{ commit: false }` to roll back a pre-submit failure.

#### Parameters

##### lease

[`ChannelLease`](../interfaces/ChannelLease.md)

##### options?

[`ReleaseChannelOptions`](../interfaces/ReleaseChannelOptions.md) = `{}`

#### Returns

`void`

***

### withChannel()

> **withChannel**\<`T`\>(`fn`): `Promise`\<`T`\>

Defined in: transactions/channel-pool.ts:425

Acquires a channel, runs `fn`, and always releases the channel. The sequence
is committed when `fn` resolves and rolled back when `fn` throws.

#### Type Parameters

##### T

`T`

#### Parameters

##### fn

(`lease`) => `T` \| `Promise`\<`T`\>

#### Returns

`Promise`\<`T`\>
