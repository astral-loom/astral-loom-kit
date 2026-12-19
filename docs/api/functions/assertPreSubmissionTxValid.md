[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / assertPreSubmissionTxValid

# Function: assertPreSubmissionTxValid()

> **assertPreSubmissionTxValid**(`transaction`, `options?`): [`PreSubmissionValidationResult`](../interfaces/PreSubmissionValidationResult.md)

Defined in: transactions/validation.ts:137

Throws a typed `StellarKitError` when the transaction exceeds XDR byte-size
or Soroban footprint ceilings.

## Parameters

### transaction

`string` \| `Transaction`

### options?

[`PreSubmissionValidationOptions`](../interfaces/PreSubmissionValidationOptions.md) = `{}`

## Returns

[`PreSubmissionValidationResult`](../interfaces/PreSubmissionValidationResult.md)
