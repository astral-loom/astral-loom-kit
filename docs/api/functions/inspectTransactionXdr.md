[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / inspectTransactionXdr

# Function: inspectTransactionXdr()

> **inspectTransactionXdr**(`xdrString`, `network?`): [`InspectedTransaction`](../interfaces/InspectedTransaction.md)

Defined in: transactions/inspect.ts:222

Decodes any base64-encoded Stellar `TransactionEnvelope` XDR string (v0, v1,
fee-bump, classic, or Soroban) into a clean, JSON-safe typed summary.
Pass `network` to compute the network-specific transaction hash.

## Parameters

### xdrString

`string`

### network?

[`NetworkName`](../type-aliases/NetworkName.md)

## Returns

[`InspectedTransaction`](../interfaces/InspectedTransaction.md)
