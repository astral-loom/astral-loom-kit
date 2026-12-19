[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / readContractBatch

# Function: readContractBatch()

> **readContractBatch**\<`T`\>(`calls`, `options`): `Promise`\<[`BatchReadResult`](../type-aliases/BatchReadResult.md)\<`T`\>[]\>

Defined in: soroban/batch.ts:39

Runs read-only Soroban contract simulations in parallel with bounded
concurrency while preserving input order. A failing call is returned as a
rejected result and never discards successful siblings.

## Type Parameters

### T

`T` = `unknown`

## Parameters

### calls

readonly [`BatchReadCall`](../interfaces/BatchReadCall.md)[]

### options

[`ReadContractBatchOptions`](../interfaces/ReadContractBatchOptions.md)

## Returns

`Promise`\<[`BatchReadResult`](../type-aliases/BatchReadResult.md)\<`T`\>[]\>
