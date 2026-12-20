[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / assertValidPublicKey

# Function: assertValidPublicKey()

> **assertValidPublicKey**(`value`, `fieldName?`): `string`

Defined in: utils/validators.ts:36

Validates a Stellar Ed25519 public key (`G...`) including StrKey checksum integrity.
Returns the trimmed valid key or throws `StellarKitError(INVALID_INPUT)`.

## Parameters

### value

`unknown`

### fieldName?

`string` = `'publicKey'`

## Returns

`string`
