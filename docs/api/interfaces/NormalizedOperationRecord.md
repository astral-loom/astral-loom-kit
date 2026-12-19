[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / NormalizedOperationRecord

# Interface: NormalizedOperationRecord

Defined in: horizon/history.ts:33

## Properties

### amount

> **amount**: `string` \| `null`

Defined in: horizon/history.ts:44

Decimal amount as returned by Horizon, or `null` when not applicable.

***

### asset

> **asset**: `string` \| `null`

Defined in: horizon/history.ts:42

`native` or `CODE:ISSUER`, or `null` when the operation moves no asset.

***

### counterparty

> **counterparty**: `string` \| `null`

Defined in: horizon/history.ts:46

The other account or contract involved, or `null` when there is none.

***

### createdAt

> **createdAt**: `string`

Defined in: horizon/history.ts:48

ISO-8601 ledger close time.

***

### direction

> **direction**: [`OperationDirection`](../type-aliases/OperationDirection.md)

Defined in: horizon/history.ts:40

***

### id

> **id**: `string`

Defined in: horizon/history.ts:35

Horizon operation ID.

***

### pagingToken

> **pagingToken**: `string`

Defined in: horizon/history.ts:37

Opaque cursor for this record; pass it as `cursor` to resume after it.

***

### successful

> **successful**: `boolean`

Defined in: horizon/history.ts:50

Whether the parent transaction succeeded.

***

### txHash

> **txHash**: `string`

Defined in: horizon/history.ts:39

***

### type

> **type**: [`HistoryOperationType`](../type-aliases/HistoryOperationType.md)

Defined in: horizon/history.ts:38
