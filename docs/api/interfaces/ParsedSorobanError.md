[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / ParsedSorobanError

# Interface: ParsedSorobanError

Defined in: errors/soroban-error.ts:16

## Properties

### category

> **category**: `"Contract"` \| `"WasmVm"` \| `"Context"` \| `"Storage"` \| `"Object"` \| `"Crypto"` \| `"Events"` \| `"Budget"` \| `"Value"` \| `"Auth"`

Defined in: errors/soroban-error.ts:17

***

### code?

> `optional` **code?**: `number`

Defined in: errors/soroban-error.ts:19

Numeric custom contract error code (e.g. `4` from `Error(Contract, #4)`).

***

### name?

> `optional` **name?**: `string`

Defined in: errors/soroban-error.ts:21

Named error variant (e.g. `InvalidAction`) or resolved custom contract error name.

***

### raw

> **raw**: `string`

Defined in: errors/soroban-error.ts:23

Raw matched Soroban error fragment (e.g. `Error(Contract, #4)`).
