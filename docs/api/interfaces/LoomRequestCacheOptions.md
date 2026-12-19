[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / LoomRequestCacheOptions

# Interface: LoomRequestCacheOptions

Defined in: network/cache.ts:1

## Properties

### defaultTtlMs?

> `optional` **defaultTtlMs?**: `number`

Defined in: network/cache.ts:5

Default time-to-live in milliseconds for cached entries. Defaults to 30000ms.

***

### maxEntries?

> `optional` **maxEntries?**: `number`

Defined in: network/cache.ts:3

Maximum number of resolved entries kept in the cache. Defaults to 256.

***

### now?

> `optional` **now?**: () => `number`

Defined in: network/cache.ts:7

Optional clock function for deterministic testing. Defaults to `Date.now`.

#### Returns

`number`
