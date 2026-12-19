[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / resolveFederationAddress

# Function: resolveFederationAddress()

> **resolveFederationAddress**(`address`, `options?`): `Promise`\<[`FederationRecord`](../interfaces/FederationRecord.md)\>

Defined in: sep/federation.ts:170

Resolves a human-readable SEP-0002 Stellar federation address (e.g. `alice*stellar.org`)
to its underlying Stellar public key and optional memo fields.

## Parameters

### address

`string`

### options?

[`FederationOptions`](../interfaces/FederationOptions.md) = `{}`

## Returns

`Promise`\<[`FederationRecord`](../interfaces/FederationRecord.md)\>
