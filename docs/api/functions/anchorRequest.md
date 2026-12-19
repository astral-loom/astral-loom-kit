[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / anchorRequest

# Function: anchorRequest()

> **anchorRequest**\<`T`\>(`baseUrl`, `options`): `Promise`\<`T`\>

Defined in: sep/anchor-http.ts:333

Performs a typed anchor REST request with HTTPS enforcement, Bearer JWT auth,
and structured mapping of anchor error payloads. Tokens are never added to
error metadata or messages.

## Type Parameters

### T

`T`

## Parameters

### baseUrl

`string`

### options

[`AnchorRequestOptions`](../interfaces/AnchorRequestOptions.md)

## Returns

`Promise`\<`T`\>
