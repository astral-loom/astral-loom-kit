[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / FederationOptions

# Interface: FederationOptions

Defined in: sep/federation.ts:5

## Properties

### allowHttp?

> `optional` **allowHttp?**: `boolean`

Defined in: sep/federation.ts:11

Explicitly opt in to plain HTTP endpoints. Defaults to false (HTTPS only).

***

### fetchFn?

> `optional` **fetchFn?**: \{(`input`, `init?`): `Promise`\<`Response`\>; (`input`, `init?`): `Promise`\<`Response`\>; \}

Defined in: sep/federation.ts:7

Injectable fetch implementation for deterministic tests.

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

### signal?

> `optional` **signal?**: `AbortSignal`

Defined in: sep/federation.ts:9

Optional AbortSignal to cancel the network requests.
