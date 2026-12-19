[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / formatUnits

# Variable: formatUnits

> `const` **formatUnits**: (`units`, `decimals`, `options?`) => `string` = `formatTokenAmount`

Defined in: utils/amounts.ts:233

Alias for `formatTokenAmount`.

Formats an exact smallest-unit `bigint` token balance into a human-readable decimal string.
Supports negative values, zero padding, and `0..36` decimals without floating-point loss.

## Parameters

### units

`string` \| `number` \| `bigint`

### decimals

`number`

### options?

[`FormatTokenAmountOptions`](../interfaces/FormatTokenAmountOptions.md)

## Returns

`string`
