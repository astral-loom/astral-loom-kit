[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / FetchTransactionHistoryOptions

# Interface: FetchTransactionHistoryOptions

Defined in: horizon/history.ts:53

## Properties

### cursor?

> `optional` **cursor?**: `string`

Defined in: horizon/history.ts:59

Resume after this paging token (from `nextCursor` or a record's `pagingToken`).

***

### horizonUrl?

> `optional` **horizonUrl?**: `string`

Defined in: horizon/history.ts:70

Custom Horizon URL used when `server` is not given.

***

### includeFailed?

> `optional` **includeFailed?**: `boolean`

Defined in: horizon/history.ts:68

Include operations from failed transactions. Default `false`.

***

### limit?

> `optional` **limit?**: `number`

Defined in: horizon/history.ts:57

Page size sent to Horizon (1 to 200, default 20).

***

### network

> **network**: [`NetworkName`](../type-aliases/NetworkName.md)

Defined in: horizon/history.ts:55

***

### order?

> `optional` **order?**: `"asc"` \| `"desc"`

Defined in: horizon/history.ts:61

Sort order, default `desc` (newest first).

***

### publicKey

> **publicKey**: `string`

Defined in: horizon/history.ts:54

***

### server?

> `optional` **server?**: `HorizonServer`

Defined in: horizon/history.ts:71

***

### types?

> `optional` **types?**: [`HistoryOperationType`](../type-aliases/HistoryOperationType.md)[]

Defined in: horizon/history.ts:66

Operation types to keep. Defaults to all classified types. Filtering happens
after the page is fetched, so a page can hold fewer than `limit` records.
