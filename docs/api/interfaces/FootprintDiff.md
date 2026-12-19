[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / FootprintDiff

# Interface: FootprintDiff

Defined in: soroban/footprint-diff.ts:151

Result of comparing a simulation footprint and its state changes.

## Example

```ts
import { diffSimulationFootprint } from 'astral-loom-kit';

const diff = diffSimulationFootprint(simulation);
console.log(diff.summary.readWriteCount, diff.updated.length);
```

## Properties

### created

> **created**: [`DecodedStateChange`](DecodedStateChange.md)[]

Defined in: soroban/footprint-diff.ts:157

State changes that created a ledger entry.

***

### deleted

> **deleted**: [`DecodedStateChange`](DecodedStateChange.md)[]

Defined in: soroban/footprint-diff.ts:161

State changes that deleted a ledger entry.

***

### readOnlyKeys

> **readOnlyKeys**: [`DecodedFootprintKey`](DecodedFootprintKey.md)[]

Defined in: soroban/footprint-diff.ts:153

Decoded read-only footprint keys.

***

### readWriteKeys

> **readWriteKeys**: [`DecodedFootprintKey`](DecodedFootprintKey.md)[]

Defined in: soroban/footprint-diff.ts:155

Decoded read-write footprint keys.

***

### summary

> **summary**: [`FootprintDiffSummary`](FootprintDiffSummary.md)

Defined in: soroban/footprint-diff.ts:163

Counts grouped by footprint key type and state change type.

***

### updated

> **updated**: [`DecodedStateChange`](DecodedStateChange.md)[]

Defined in: soroban/footprint-diff.ts:159

State changes that updated or restored a ledger entry.
