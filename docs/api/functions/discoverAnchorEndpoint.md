[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / discoverAnchorEndpoint

# Function: discoverAnchorEndpoint()

> **discoverAnchorEndpoint**(`domain`, `tomlKeys`, `label`, `fetchImpl?`): `Promise`\<`string`\>

Defined in: sep/anchor-http.ts:143

Creates a client from an anchor domain after eagerly resolving stellar.toml.

## Parameters

### domain

`string`

### tomlKeys

`string`[]

### label

`string`

### fetchImpl?

\{(`input`, `init?`): `Promise`\<`Response`\>; (`input`, `init?`): `Promise`\<`Response`\>; \}

## Returns

`Promise`\<`string`\>
