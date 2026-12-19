[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / ExtendFootprintEntry

# Interface: ExtendFootprintEntry

Defined in: soroban/helpers.ts:501

## Properties

### contractId

> **contractId**: `string`

Defined in: soroban/helpers.ts:502

***

### durability

> **durability**: [`ExtendFootprintDurability`](../type-aliases/ExtendFootprintDurability.md)

Defined in: soroban/helpers.ts:503

***

### key?

> `optional` **key?**: `ScVal`

Defined in: soroban/helpers.ts:505

Storage key for persistent entries, or the wasm hash (bytes ScVal) for code entries.

***

### wasmHash?

> `optional` **wasmHash?**: `string` \| `Uint8Array`\<`ArrayBufferLike`\>

Defined in: soroban/helpers.ts:507

Hex string or raw 32-byte wasm hash for `code` durability entries.
