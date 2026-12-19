[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / ChannelAccountPoolOptions

# Interface: ChannelAccountPoolOptions

Defined in: transactions/channel-pool.ts:214

## Properties

### channels

> **channels**: (`string` \| `Keypair`)[]

Defined in: transactions/channel-pool.ts:216

Channel accounts as Keypair instances or `G...` public keys.

***

### leaseTimeoutMs?

> `optional` **leaseTimeoutMs?**: `number`

Defined in: transactions/channel-pool.ts:220

Maximum time to wait for a free channel before timing out. Defaults to 30s.

***

### now?

> `optional` **now?**: () => `number`

Defined in: transactions/channel-pool.ts:222

Optional clock for deterministic timestamps.

#### Returns

`number`

***

### sequenceManager

> **sequenceManager**: [`SequenceManager`](../classes/SequenceManager.md)

Defined in: transactions/channel-pool.ts:218

Sequence manager used to reserve/commit/rollback channel sequences.
