[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep10AuthOptions

# Interface: Sep10AuthOptions

Defined in: sep/sep10.ts:8

## Properties

### adapter

> **adapter**: [`WalletAdapter`](WalletAdapter.md)

Defined in: sep/sep10.ts:12

Wallet adapter used to identify and sign the SEP-0010 challenge transaction.

***

### allowHttp?

> `optional` **allowHttp?**: `boolean`

Defined in: sep/sep10.ts:28

Explicitly opt in to plain HTTP endpoints. Defaults to false (HTTPS only).

***

### clientDomain?

> `optional` **clientDomain?**: `string`

Defined in: sep/sep10.ts:18

Optional client_domain for SEP-0010 client attribution.

***

### domain

> **domain**: `string`

Defined in: sep/sep10.ts:10

Anchor domain hosting `/.well-known/stellar.toml`.

***

### fetchFn?

> `optional` **fetchFn?**: \{(`input`, `init?`): `Promise`\<`Response`\>; (`input`, `init?`): `Promise`\<`Response`\>; \}

Defined in: sep/sep10.ts:24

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

### homeDomain?

> `optional` **homeDomain?**: `string`

Defined in: sep/sep10.ts:16

Optional home_domain override (defaults to `domain`).

***

### network

> **network**: [`NetworkName`](../type-aliases/NetworkName.md)

Defined in: sep/sep10.ts:14

Target Stellar network (`mainnet`, `testnet`, `futurenet`).

***

### signal?

> `optional` **signal?**: `AbortSignal`

Defined in: sep/sep10.ts:26

Optional AbortSignal to cancel network requests.

***

### signingKey?

> `optional` **signingKey?**: `string`

Defined in: sep/sep10.ts:22

Optional SIGNING_KEY override (skips stellar.toml lookup if `webAuthEndpoint` is also provided).

***

### webAuthEndpoint?

> `optional` **webAuthEndpoint?**: `string`

Defined in: sep/sep10.ts:20

Optional WEB_AUTH_ENDPOINT override (skips stellar.toml lookup if `signingKey` is also provided).
