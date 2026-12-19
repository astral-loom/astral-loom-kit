[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / redactStellarSecrets

# Function: redactStellarSecrets()

> **redactStellarSecrets**(`str`): `string`

Defined in: errors/mapper.ts:110

Redacts valid Stellar Ed25519 secret seeds (`S[A-Z2-7]{55}`) from a string
while leaving public keys (`G...`), contract IDs (`C...`), and other text intact.

## Parameters

### str

`string`

## Returns

`string`
