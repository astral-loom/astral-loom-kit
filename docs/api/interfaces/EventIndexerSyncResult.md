[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / EventIndexerSyncResult

# Interface: EventIndexerSyncResult

Defined in: soroban/indexer.ts:75

## Properties

### batches

> **batches**: `number`

Defined in: soroban/indexer.ts:79

Number of batches delivered to `onBatch` during this sync.

***

### checkpoint

> **checkpoint**: [`IndexerCheckpoint`](IndexerCheckpoint.md)

Defined in: soroban/indexer.ts:81

Checkpoint after this sync (last committed checkpoint or initial state).

***

### eventsProcessed

> **eventsProcessed**: `number`

Defined in: soroban/indexer.ts:77

Total events delivered to `onBatch` during this sync.

***

### gapDetected

> **gapDetected**: `boolean`

Defined in: soroban/indexer.ts:83

True if a retention gap was detected and reported during this sync.

***

### latestLedger?

> `optional` **latestLedger?**: `number`

Defined in: soroban/indexer.ts:85

Latest ledger reported by the RPC server, when known.
