[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / fetchStellarToml

# Function: fetchStellarToml()

> **fetchStellarToml**(`domain`, `options?`): `Promise`\<[`StellarToml`](../interfaces/StellarToml.md)\>

Defined in: sep/toml.ts:593

Fetches and parses `https://<domain>/.well-known/stellar.toml` per SEP-0001,
enforcing HTTPS by default, a 100 KB response size cap, prototype-pollution guards,
and an in-memory TTL cache.

## Parameters

### domain

`string`

### options?

[`FetchStellarTomlOptions`](../interfaces/FetchStellarTomlOptions.md) = `{}`

## Returns

`Promise`\<[`StellarToml`](../interfaces/StellarToml.md)\>
