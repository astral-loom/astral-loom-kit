[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / AnchorRequestOptions

# Interface: AnchorRequestOptions

Defined in: sep/anchor-http.ts:300

## Properties

### fetchImpl?

> `optional` **fetchImpl?**: \{(`input`, `init?`): `Promise`\<`Response`\>; (`input`, `init?`): `Promise`\<`Response`\>; \}

Defined in: sep/anchor-http.ts:307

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

### form?

> `optional` **form?**: `Record`\<`string`, `string` \| `number` \| `boolean` \| `undefined`\>

Defined in: sep/anchor-http.ts:305

***

### json?

> `optional` **json?**: `unknown`

Defined in: sep/anchor-http.ts:304

***

### jwt?

> `optional` **jwt?**: `string`

Defined in: sep/anchor-http.ts:306

***

### method

> **method**: `"GET"` \| `"POST"` \| `"PATCH"`

Defined in: sep/anchor-http.ts:301

***

### path

> **path**: `string`

Defined in: sep/anchor-http.ts:302

***

### query?

> `optional` **query?**: `Record`\<`string`, `string` \| `number` \| `boolean` \| `undefined`\>

Defined in: sep/anchor-http.ts:303
