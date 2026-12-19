[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / SafeTimeboundsOptions

# Interface: SafeTimeboundsOptions

Defined in: transactions/timebounds.ts:5

## Properties

### allowLocalFallback?

> `optional` **allowLocalFallback?**: `boolean`

Defined in: transactions/timebounds.ts:12

Local-clock fallback is disabled unless explicitly requested.

***

### horizonUrl?

> `optional` **horizonUrl?**: `string`

Defined in: transactions/timebounds.ts:9

***

### minTimeOffsetSeconds?

> `optional` **minTimeOffsetSeconds?**: `number`

Defined in: transactions/timebounds.ts:8

***

### network

> **network**: [`NetworkName`](../type-aliases/NetworkName.md)

Defined in: transactions/timebounds.ts:6

***

### now?

> `optional` **now?**: () => `number`

Defined in: transactions/timebounds.ts:13

#### Returns

`number`

***

### server?

> `optional` **server?**: `HorizonServer`

Defined in: transactions/timebounds.ts:10

***

### ttlSeconds?

> `optional` **ttlSeconds?**: `number`

Defined in: transactions/timebounds.ts:7
