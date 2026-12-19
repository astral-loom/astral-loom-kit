[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / AnchorClientOptions

# Interface: AnchorClientOptions

Defined in: sep/anchor-http.ts:17

## Properties

### baseUrl?

> `optional` **baseUrl?**: `string`

Defined in: sep/anchor-http.ts:19

Explicit anchor base URL. Must use HTTPS.

***

### domain?

> `optional` **domain?**: `string`

Defined in: sep/anchor-http.ts:21

Anchor domain used to discover the server URL from stellar.toml.

***

### fetch?

> `optional` **fetch?**: \{(`input`, `init?`): `Promise`\<`Response`\>; (`input`, `init?`): `Promise`\<`Response`\>; \}

Defined in: sep/anchor-http.ts:23

Optional fetch implementation for tests or custom runtimes.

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
