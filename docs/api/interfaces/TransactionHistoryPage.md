[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / TransactionHistoryPage

# Interface: TransactionHistoryPage

Defined in: horizon/history.ts:74

## Properties

### fetchNext

> **fetchNext**: () => `Promise`\<`TransactionHistoryPage`\>

Defined in: horizon/history.ts:81

Fetches the following page with the same options. Resolves to an empty page when done.

#### Returns

`Promise`\<`TransactionHistoryPage`\>

***

### hasMore

> **hasMore**: `boolean`

Defined in: horizon/history.ts:79

`true` when Horizon returned a full page, so more records may follow.

***

### nextCursor

> **nextCursor**: `string` \| `null`

Defined in: horizon/history.ts:77

Cursor for the next page, or `null` when this page was empty.

***

### records

> **records**: [`NormalizedOperationRecord`](NormalizedOperationRecord.md)[]

Defined in: horizon/history.ts:75
