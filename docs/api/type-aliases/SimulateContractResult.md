[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / SimulateContractResult

# Type Alias: SimulateContractResult\<T\>

> **SimulateContractResult**\<`T`\> = \{ `decodedResult?`: `T`; `minResourceFee`: `string`; `retval?`: `xdr.ScVal`; `simulation`: `rpc.Api.SimulateTransactionSuccessResponse`; `status`: `"success"`; \} \| \{ `minResourceFee`: `string`; `restorePreamble`: `rpc.Api.SimulateTransactionRestoreResponse`\[`"restorePreamble"`\]; `simulation`: `rpc.Api.SimulateTransactionRestoreResponse`; `status`: `"restore"`; \}

Defined in: soroban/helpers.ts:145

## Type Parameters

### T

`T` = `unknown`
