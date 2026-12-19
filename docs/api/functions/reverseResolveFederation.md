[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / reverseResolveFederation

# Function: reverseResolveFederation()

> **reverseResolveFederation**(`publicKey`, `domain`, `options?`): `Promise`\<[`FederationRecord`](../interfaces/FederationRecord.md)\>

Defined in: sep/federation.ts:182

Performs a reverse SEP-0002 federation lookup for a Stellar `G...` public key
against the federation server advertised by `domain`.

## Parameters

### publicKey

`string`

### domain

`string`

### options?

[`FederationOptions`](../interfaces/FederationOptions.md) = `{}`

## Returns

`Promise`\<[`FederationRecord`](../interfaces/FederationRecord.md)\>
