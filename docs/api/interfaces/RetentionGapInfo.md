[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / RetentionGapInfo

# Interface: RetentionGapInfo

Defined in: soroban/indexer.ts:18

## Properties

### latestLedger

> **latestLedger**: `number`

Defined in: soroban/indexer.ts:25

Latest ledger known to the RPC server when the gap was detected.

***

### message

> **message**: `string`

Defined in: soroban/indexer.ts:29

Human-readable warning message.

***

### oldestLedger

> **oldestLedger**: `number`

Defined in: soroban/indexer.ts:23

Oldest ledger still retained by the RPC server.

***

### requestedStartLedger

> **requestedStartLedger**: `number`

Defined in: soroban/indexer.ts:21

Ledger the indexer wanted to start from.

***

### skippedLedgers

> **skippedLedgers**: `number`

Defined in: soroban/indexer.ts:27

Number of ledgers that can no longer be indexed.

***

### timestamp

> **timestamp**: `number`

Defined in: soroban/indexer.ts:31

Epoch milliseconds when the gap was detected.

***

### type

> **type**: `"RETENTION_GAP"`

Defined in: soroban/indexer.ts:19
