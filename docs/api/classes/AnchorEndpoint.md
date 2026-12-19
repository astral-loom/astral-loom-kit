[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / AnchorEndpoint

# Class: AnchorEndpoint

Defined in: sep/anchor-http.ts:104

Resolves an explicit base URL or lazily discovers it from stellar.toml.

## Constructors

### Constructor

> **new AnchorEndpoint**(`config`, `tomlKeys`, `label`): `AnchorEndpoint`

Defined in: sep/anchor-http.ts:110

#### Parameters

##### config

[`AnchorClientInit`](../type-aliases/AnchorClientInit.md)

##### tomlKeys

`string`[]

##### label

`string`

#### Returns

`AnchorEndpoint`

## Methods

### resolve()

> **resolve**(): `Promise`\<`string`\>

Defined in: sep/anchor-http.ts:121

#### Returns

`Promise`\<`string`\>
