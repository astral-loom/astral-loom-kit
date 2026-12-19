[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / assertValidMuxedAccount

# Function: assertValidMuxedAccount()

> **assertValidMuxedAccount**(`value`, `fieldName?`): `string`

Defined in: utils/validators.ts:81

Validates a Stellar muxed account address (`M...`) including StrKey checksum integrity.
Returns the trimmed valid muxed account or throws `StellarKitError(INVALID_INPUT)`.

## Parameters

### value

`unknown`

### fieldName?

`string` = `'muxedAccount'`

## Returns

`string`
