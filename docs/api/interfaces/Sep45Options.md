[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep45Options

# Interface: Sep45Options

Defined in: sep/sep45.ts:15

## Properties

### clientDomain?

> `optional` **clientDomain?**: `string`

Defined in: sep/sep45.ts:20

***

### contractAccountId

> **contractAccountId**: `string`

Defined in: sep/sep45.ts:17

***

### domain

> **domain**: `string`

Defined in: sep/sep45.ts:16

***

### fetchFn?

> `optional` **fetchFn?**: \{(`input`, `init?`): `Promise`\<`Response`\>; (`input`, `init?`): `Promise`\<`Response`\>; \}

Defined in: sep/sep45.ts:21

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

### network

> **network**: [`NetworkName`](../type-aliases/NetworkName.md)

Defined in: sep/sep45.ts:18

***

### signAuthEntries

> **signAuthEntries**: (`entries`) => `Promise`\<`SorobanAuthorizationEntry`[]\>

Defined in: sep/sep45.ts:23

Sign only the client and optional client-domain entries, preserving their order.

#### Parameters

##### entries

`SorobanAuthorizationEntry`[]

#### Returns

`Promise`\<`SorobanAuthorizationEntry`[]\>

***

### webAuthContractId?

> `optional` **webAuthContractId?**: `string`

Defined in: sep/sep45.ts:19
