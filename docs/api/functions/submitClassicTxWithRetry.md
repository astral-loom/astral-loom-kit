[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / submitClassicTxWithRetry

# Function: submitClassicTxWithRetry()

> **submitClassicTxWithRetry**(`options`): `Promise`\<[`SubmitClassicTxResult`](../interfaces/SubmitClassicTxResult.md)\>

Defined in: horizon/submit.ts:114

Submits a classic Stellar transaction to Horizon with automatic HTTP 504 / transient
timeout recovery via hash polling.

Definitive 4xx rejections (e.g. `tx_bad_auth`, `op_underfunded`) are immediately mapped
and thrown as `StellarKitError` without retrying.

## Parameters

### options

[`SubmitClassicTxOptions`](../interfaces/SubmitClassicTxOptions.md)

## Returns

`Promise`\<[`SubmitClassicTxResult`](../interfaces/SubmitClassicTxResult.md)\>
