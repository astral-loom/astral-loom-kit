[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / FetchAccountBalanceSummaryParams

# Interface: FetchAccountBalanceSummaryParams

Defined in: network/account.ts:32

## Properties

### fetchFn?

> `optional` **fetchFn?**: \{(`input`, `init?`): `Promise`\<`Response`\>; (`input`, `init?`): `Promise`\<`Response`\>; \}

Defined in: network/account.ts:37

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

### horizonUrl?

> `optional` **horizonUrl?**: `string`

Defined in: network/account.ts:35

***

### network?

> `optional` **network?**: [`CustomNetworkName`](../type-aliases/CustomNetworkName.md)

Defined in: network/account.ts:34

***

### publicKey

> **publicKey**: `string`

Defined in: network/account.ts:33

***

### signal?

> `optional` **signal?**: `AbortSignal`

Defined in: network/account.ts:36
