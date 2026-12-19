[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / jsToScVal

# Function: jsToScVal()

> **jsToScVal**(`val`, `type?`): `ScVal`

Defined in: soroban/helpers.ts:100

Converts a JavaScript value into a Soroban `xdr.ScVal`.
Pass an optional `type` hint (`'address'`, `'symbol'`, `'u32'`, `'i128'`, etc.)
to encode strongly-typed contract arguments.

## Parameters

### val

`unknown`

### type?

[`ScValTypeHint`](../type-aliases/ScValTypeHint.md)

## Returns

`ScVal`
