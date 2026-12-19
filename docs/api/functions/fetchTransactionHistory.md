[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / fetchTransactionHistory

# Function: fetchTransactionHistory()

> **fetchTransactionHistory**(`options`): `Promise`\<[`TransactionHistoryPage`](../interfaces/TransactionHistoryPage.md)\>

Defined in: horizon/history.ts:249

Fetches an account's operation history from Horizon and normalizes payments,
path payments, account creations, Soroban invocations and trustline changes into
`NormalizedOperationRecord` items with an `in` / `out` / `neutral` direction.

Pagination uses opaque paging tokens: pass `nextCursor` back as `cursor`, or call
`fetchNext()`. Operation types outside `types` are skipped but still advance the cursor.

## Parameters

### options

[`FetchTransactionHistoryOptions`](../interfaces/FetchTransactionHistoryOptions.md)

## Returns

`Promise`\<[`TransactionHistoryPage`](../interfaces/TransactionHistoryPage.md)\>
