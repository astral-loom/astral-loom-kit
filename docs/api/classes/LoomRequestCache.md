[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / LoomRequestCache

# Class: LoomRequestCache

Defined in: network/cache.ts:20

Bounded LRU + TTL response cache with in-flight promise deduplication.
Coalesces concurrent identical requests into a single execution, never caches
rejected promises, and ensures late rejections cannot evict replacement entries.

## Constructors

### Constructor

> **new LoomRequestCache**(`options?`): `LoomRequestCache`

Defined in: network/cache.ts:27

#### Parameters

##### options?

[`LoomRequestCacheOptions`](../interfaces/LoomRequestCacheOptions.md) = `{}`

#### Returns

`LoomRequestCache`

## Accessors

### inFlightCount

#### Get Signature

> **get** **inFlightCount**(): `number`

Defined in: network/cache.ts:50

Number of currently active in-flight deduplicated requests.

##### Returns

`number`

***

### size

#### Get Signature

> **get** **size**(): `number`

Defined in: network/cache.ts:44

Number of currently stored (possibly unexpired) entries in the cache.

##### Returns

`number`

## Methods

### clear()

> **clear**(): `void`

Defined in: network/cache.ts:163

Clears all cached and in-flight entries.

#### Returns

`void`

***

### get()

> **get**\<`T`\>(`key`): `T` \| `undefined`

Defined in: network/cache.ts:55

Retrieves a non-expired cached value and refreshes its LRU recency.

#### Type Parameters

##### T

`T`

#### Parameters

##### key

`string`

#### Returns

`T` \| `undefined`

***

### getOrFetch()

> **getOrFetch**\<`T`\>(`key`, `fetcher`, `ttlMs?`): `Promise`\<`T`\>

Defined in: network/cache.ts:100

Returns a cached value if fresh, joins an existing in-flight promise for `key`,
or invokes `fetcher` and caches its resolved value. Rejected promises are never cached.

#### Type Parameters

##### T

`T`

#### Parameters

##### key

`string`

##### fetcher

() => `Promise`\<`T`\>

##### ttlMs?

`number`

#### Returns

`Promise`\<`T`\>

***

### invalidate()

> **invalidate**(`prefix?`): `void`

Defined in: network/cache.ts:143

Invalidates cached entries and detaches in-flight entries.
When `prefix` is provided, only keys starting with `prefix` are invalidated.

#### Parameters

##### prefix?

`string`

#### Returns

`void`

***

### set()

> **set**\<`T`\>(`key`, `value`, `ttlMs?`): `void`

Defined in: network/cache.ts:71

Stores a value with an optional per-entry TTL, evicting expired and LRU entries.

#### Type Parameters

##### T

`T`

#### Parameters

##### key

`string`

##### value

`T`

##### ttlMs?

`number`

#### Returns

`void`
