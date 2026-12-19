[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / encodeMuxedAccount

# Function: encodeMuxedAccount()

> **encodeMuxedAccount**(`basePublicKey`, `id`): `string`

Defined in: accounts/muxed.ts:44

Encodes a base Ed25519 Stellar public key (`G...`) and a 64-bit unsigned integer ID
into a SEP-0023 muxed account address (`M...`).

## Parameters

### basePublicKey

`string`

### id

`string` \| `bigint`

## Returns

`string`
