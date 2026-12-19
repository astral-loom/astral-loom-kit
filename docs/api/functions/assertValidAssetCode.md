[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / assertValidAssetCode

# Function: assertValidAssetCode()

> **assertValidAssetCode**(`value`, `fieldName?`): `string`

Defined in: utils/validators.ts:96

Validates a Stellar asset code (1-12 ASCII alphanumeric characters).
Returns the trimmed valid asset code or throws `StellarKitError(INVALID_INPUT)`.

## Parameters

### value

`unknown`

### fieldName?

`string` = `'assetCode'`

## Returns

`string`
