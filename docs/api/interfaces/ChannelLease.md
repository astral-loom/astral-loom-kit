[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / ChannelLease

# Interface: ChannelLease

Defined in: transactions/channel-pool.ts:201

## Properties

### channelId

> **channelId**: `string`

Defined in: transactions/channel-pool.ts:203

Channel account public key (same as `publicKey`).

***

### keypair?

> `optional` **keypair?**: `Keypair`

Defined in: transactions/channel-pool.ts:207

Channel Keypair when the pool was configured with full keypairs.

***

### leasedAt

> **leasedAt**: `number`

Defined in: transactions/channel-pool.ts:211

Timestamp (ms) when the lease was acquired.

***

### publicKey

> **publicKey**: `string`

Defined in: transactions/channel-pool.ts:205

Channel account public key.

***

### sequence

> **sequence**: `string`

Defined in: transactions/channel-pool.ts:209

Reserved sequence number for this lease.
