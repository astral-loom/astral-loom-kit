[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / FootprintDiffSummary

# Interface: FootprintDiffSummary

Defined in: soroban/footprint-diff.ts:121

Counts that summarize a footprint diff.

## Example

```ts
import type { FootprintDiffSummary } from 'astral-loom-kit';

const summary: FootprintDiffSummary = {
  readOnlyCount: 1,
  readWriteCount: 1,
  createdCount: 0,
  updatedCount: 1,
  deletedCount: 0,
  totalFootprintKeys: 2,
  totalStateChanges: 1,
  byType: { persistent: 1, contractCode: 1 },
};
```

## Properties

### byType

> **byType**: `Record`\<`string`, `number`\>

Defined in: soroban/footprint-diff.ts:137

Count of footprint keys grouped by decoded key type.

***

### createdCount

> **createdCount**: `number`

Defined in: soroban/footprint-diff.ts:127

Number of state changes that created an entry.

***

### deletedCount

> **deletedCount**: `number`

Defined in: soroban/footprint-diff.ts:131

Number of state changes that deleted an entry.

***

### readOnlyCount

> **readOnlyCount**: `number`

Defined in: soroban/footprint-diff.ts:123

Number of read-only footprint keys.

***

### readWriteCount

> **readWriteCount**: `number`

Defined in: soroban/footprint-diff.ts:125

Number of read-write footprint keys.

***

### totalFootprintKeys

> **totalFootprintKeys**: `number`

Defined in: soroban/footprint-diff.ts:133

Total number of footprint keys across read-only and read-write sets.

***

### totalStateChanges

> **totalStateChanges**: `number`

Defined in: soroban/footprint-diff.ts:135

Total number of state change entries.

***

### updatedCount

> **updatedCount**: `number`

Defined in: soroban/footprint-diff.ts:129

Number of state changes that updated or restored an entry.
