[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / PreSubmissionValidationResult

# Interface: PreSubmissionValidationResult

Defined in: transactions/validation.ts:33

## Properties

### footprint

> **footprint**: [`SorobanFootprintSummary`](SorobanFootprintSummary.md) \| `null`

Defined in: transactions/validation.ts:40

Soroban footprint counts, or null for non-Soroban transactions.

***

### valid

> **valid**: `boolean`

Defined in: transactions/validation.ts:34

***

### violations

> **violations**: `string`[]

Defined in: transactions/validation.ts:42

Human-readable limit violations. Empty when valid.

***

### xdrBase64Length

> **xdrBase64Length**: `number`

Defined in: transactions/validation.ts:38

Length of the base64-encoded XDR string.

***

### xdrBytes

> **xdrBytes**: `number`

Defined in: transactions/validation.ts:36

Raw decoded XDR byte length of the transaction envelope.
