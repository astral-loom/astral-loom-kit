[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / FetchStellarTomlOptions

# Interface: FetchStellarTomlOptions

Defined in: sep/toml.ts:10

## Properties

### allowHttp?

> `optional` **allowHttp?**: `boolean`

Defined in: sep/toml.ts:12

Explicitly opt in to plain HTTP. Defaults to false (HTTPS only).

***

### cacheTtlMs?

> `optional` **cacheTtlMs?**: `number`

Defined in: sep/toml.ts:14

Cache TTL in milliseconds. Set to 0 to bypass caching. Defaults to 300000 (5 min).

***

### fetchFn?

> `optional` **fetchFn?**: \{(`input`, `init?`): `Promise`\<`Response`\>; (`input`, `init?`): `Promise`\<`Response`\>; \}

Defined in: sep/toml.ts:18

Injectable fetch implementation for testing or custom transports.

#### Call Signature

> (`input`, `init?`): `Promise`\<`Response`\>

[MDN Reference](https://developer.mozilla.org/docs/Web/API/Window/fetch)

##### Parameters

###### input

`RequestInfo` \| `URL`

###### init?

`RequestInit`

##### Returns

`Promise`\<`Response`\>

#### Call Signature

> (`input`, `init?`): `Promise`\<`Response`\>

[MDN Reference](https://developer.mozilla.org/docs/Web/API/Window/fetch)

##### Parameters

###### input

`string` \| `Request` \| `URL`

###### init?

`RequestInit`

##### Returns

`Promise`\<`Response`\>

***

### maxBytes?

> `optional` **maxBytes?**: `number`

Defined in: sep/toml.ts:16

Maximum response body size in bytes. Defaults to 102400 (100 KB).

***

### signal?

> `optional` **signal?**: `AbortSignal`

Defined in: sep/toml.ts:20

Optional AbortSignal to cancel the network request.
