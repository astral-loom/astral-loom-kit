[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / assertValidContractId

# Function: assertValidContractId()

> **assertValidContractId**(`value`, `fieldName?`): `string`

Defined in: utils/validators.ts:51

Validates a Soroban contract ID (`C...`) including StrKey checksum integrity.
Returns the trimmed valid contract ID or throws `StellarKitError(INVALID_INPUT)`.

## Parameters

### value

`unknown`

### fieldName?

`string` = `'contractId'`

## Returns

`string`
