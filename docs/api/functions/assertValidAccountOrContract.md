[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / assertValidAccountOrContract

# Function: assertValidAccountOrContract()

> **assertValidAccountOrContract**(`value`, `fieldName?`): `string`

Defined in: utils/validators.ts:66

Validates either a Stellar Ed25519 public key (`G...`) or Soroban contract ID (`C...`).
Returns the trimmed valid address or throws `StellarKitError(INVALID_INPUT)`.

## Parameters

### value

`unknown`

### fieldName?

`string` = `'address'`

## Returns

`string`
