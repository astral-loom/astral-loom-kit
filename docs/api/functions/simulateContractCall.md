[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / simulateContractCall

# Function: simulateContractCall()

> **simulateContractCall**\<`T`\>(`params`): `Promise`\<[`SimulateContractResult`](../type-aliases/SimulateContractResult.md)\<`T`\>\>

Defined in: soroban/helpers.ts:164

Simulates a Soroban transaction against Soroban RPC, distinguishing success,
state restoration required, and simulation errors.

## Type Parameters

### T

`T` = `unknown`

## Parameters

### params

[`SimulateContractParams`](../interfaces/SimulateContractParams.md)

## Returns

`Promise`\<[`SimulateContractResult`](../type-aliases/SimulateContractResult.md)\<`T`\>\>
