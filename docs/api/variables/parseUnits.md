[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / parseUnits

# Variable: parseUnits

> `const` **parseUnits**: (`amount`, `decimals`) => `bigint` = `parseTokenAmount`

Defined in: utils/amounts.ts:230

Alias for `parseTokenAmount`.

Parses a human-readable decimal token amount into its exact smallest-unit `bigint`
representation using arbitrary `0..36` decimal precision.

Rejects scientific notation, `NaN`, `Infinity`, and excess fractional digits
with a typed `StellarKitError`.

## Parameters

### amount

`string` \| `number`

### decimals

`number`

## Returns

`bigint`
