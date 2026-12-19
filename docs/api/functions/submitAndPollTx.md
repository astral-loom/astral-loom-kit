[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / submitAndPollTx

# Function: submitAndPollTx()

> **submitAndPollTx**\<`T`\>(`params`): `Promise`\<[`SubmitAndPollResult`](../interfaces/SubmitAndPollResult.md)\<`T`\>\>

Defined in: soroban/helpers.ts:397

Submits a signed Soroban transaction to Soroban RPC and polls `getTransaction`
until the ledger confirms success or failure.

## Type Parameters

### T

`T` = `unknown`

## Parameters

### params

[`SubmitAndPollParams`](../interfaces/SubmitAndPollParams.md)

## Returns

`Promise`\<[`SubmitAndPollResult`](../interfaces/SubmitAndPollResult.md)\<`T`\>\>
