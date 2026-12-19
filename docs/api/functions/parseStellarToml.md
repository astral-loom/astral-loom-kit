[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / parseStellarToml

# Function: parseStellarToml()

> **parseStellarToml**(`raw`): [`StellarToml`](../interfaces/StellarToml.md)

Defined in: sep/toml.ts:405

Zero-dependency SEP-0001 TOML parser subset covering top-level key-values,
arrays, standard tables, and `[[CURRENCIES]]` / `[[PRINCIPALS]]` / `[[VALIDATORS]]`
array-of-tables while rejecting prototype-polluting keys.

## Parameters

### raw

`string`

## Returns

[`StellarToml`](../interfaces/StellarToml.md)
