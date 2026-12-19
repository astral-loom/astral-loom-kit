[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / calculatePoolShareValue

# Function: calculatePoolShareValue()

> **calculatePoolShareValue**(`params`): [`PoolShareValue`](../interfaces/PoolShareValue.md)

Defined in: horizon/pools.ts:116

Converts an LP share balance into the underlying reserve amounts it represents,
using exact `BigInt` stroop arithmetic (`reserve * userShares / totalShares`, rounded down).

## Parameters

### params

[`CalculatePoolShareValueParams`](../interfaces/CalculatePoolShareValueParams.md)

## Returns

[`PoolShareValue`](../interfaces/PoolShareValue.md)
