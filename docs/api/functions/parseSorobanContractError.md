[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / parseSorobanContractError

# Function: parseSorobanContractError()

> **parseSorobanContractError**(`errorOrText`, `customErrorMap?`): [`ParsedSorobanError`](../interfaces/ParsedSorobanError.md) \| `null`

Defined in: errors/soroban-error.ts:117

Parses a Soroban RPC `HostError` / `Error(Category, Detail)` string or error object
into structured category, numeric code, and human-readable name.

Returns `null` cleanly for non-Soroban errors without throwing.

## Parameters

### errorOrText

`unknown`

### customErrorMap?

[`SorobanCustomErrorMap`](../type-aliases/SorobanCustomErrorMap.md)

## Returns

[`ParsedSorobanError`](../interfaces/ParsedSorobanError.md) \| `null`
