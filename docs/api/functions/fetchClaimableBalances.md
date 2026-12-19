[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / fetchClaimableBalances

# Function: fetchClaimableBalances()

> **fetchClaimableBalances**(`options`): `Promise`\<[`ClaimableBalanceRecord`](../interfaces/ClaimableBalanceRecord.md)[]\>

Defined in: horizon/claimables.ts:261

Fetches claimable balances for a claimant account from Horizon and evaluates
each balance's claim predicate into a structured `claimable` / `locked` / `expired` status.

## Parameters

### options

[`FetchClaimableBalancesOptions`](../interfaces/FetchClaimableBalancesOptions.md)

## Returns

`Promise`\<[`ClaimableBalanceRecord`](../interfaces/ClaimableBalanceRecord.md)[]\>
