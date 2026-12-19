[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / fetchLiquidityPool

# Function: fetchLiquidityPool()

> **fetchLiquidityPool**(`options`): `Promise`\<[`LiquidityPoolInfo`](../interfaces/LiquidityPoolInfo.md)\>

Defined in: horizon/pools.ts:154

Fetches a single AMM liquidity pool by its 64-character hex ID.
A Horizon 404 throws `StellarKitError(DOES_NOT_EXIST)`.

## Parameters

### options

[`FetchLiquidityPoolOptions`](../interfaces/FetchLiquidityPoolOptions.md)

## Returns

`Promise`\<[`LiquidityPoolInfo`](../interfaces/LiquidityPoolInfo.md)\>
