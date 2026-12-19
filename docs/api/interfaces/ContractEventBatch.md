[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / ContractEventBatch

# Interface: ContractEventBatch

Defined in: soroban/indexer.ts:36

## Properties

### cursor

> **cursor**: `string`

Defined in: soroban/indexer.ts:39

Paging cursor after the last event in this batch.

***

### events

> **events**: `EventResponse`[]

Defined in: soroban/indexer.ts:37

***

### fromLedger

> **fromLedger**: `number`

Defined in: soroban/indexer.ts:41

First ledger covered by this batch.

***

### ledger

> **ledger**: `number`

Defined in: soroban/indexer.ts:45

Alias for `toLedger`: highest ledger touched by events in this batch.

***

### toLedger

> **toLedger**: `number`

Defined in: soroban/indexer.ts:43

Highest ledger touched by events in this batch.
