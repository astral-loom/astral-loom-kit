[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / validatePreSubmissionTx

# Function: validatePreSubmissionTx()

> **validatePreSubmissionTx**(`transaction`, `options?`): [`PreSubmissionValidationResult`](../interfaces/PreSubmissionValidationResult.md)

Defined in: transactions/validation.ts:85

Validates a transaction before submission against XDR byte-size and Soroban
footprint entry ceilings. Accepts a built `Transaction` or a base64 XDR string.

## Parameters

### transaction

`string` \| `Transaction`

### options?

[`PreSubmissionValidationOptions`](../interfaces/PreSubmissionValidationOptions.md) = `{}`

## Returns

[`PreSubmissionValidationResult`](../interfaces/PreSubmissionValidationResult.md)
