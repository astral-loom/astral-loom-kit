[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / parseTokenAmount

# Function: parseTokenAmount()

> **parseTokenAmount**(`amount`, `decimals`): `bigint`

Defined in: utils/amounts.ts:109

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
