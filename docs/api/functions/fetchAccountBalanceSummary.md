[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / fetchAccountBalanceSummary

# Function: fetchAccountBalanceSummary()

> **fetchAccountBalanceSummary**(`params`): `Promise`\<[`AccountBalanceSummary`](../interfaces/AccountBalanceSummary.md)\>

Defined in: network/account.ts:63

Fetches an account's balances and calculates its minimum XLM reserve from Horizon.
Supports `AbortSignal` for clean request cancellation.

## Parameters

### params

[`FetchAccountBalanceSummaryParams`](../interfaces/FetchAccountBalanceSummaryParams.md)

## Returns

`Promise`\<[`AccountBalanceSummary`](../interfaces/AccountBalanceSummary.md)\>
