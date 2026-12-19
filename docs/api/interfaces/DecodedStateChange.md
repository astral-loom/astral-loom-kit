[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / DecodedStateChange

# Interface: DecodedStateChange

Defined in: soroban/footprint-diff.ts:91

A decoded state change entry from a simulation response.

## Example

```ts
import type { DecodedStateChange } from 'astral-loom-kit';

const change: DecodedStateChange = {
  type: 'updated',
  key: { type: 'persistent', key: 'counter' },
  before: 1,
  after: 2,
};
```

## Properties

### after

> **after**: `unknown`

Defined in: soroban/footprint-diff.ts:99

Decoded value after the change, or `null` when the entry was removed.

***

### before

> **before**: `unknown`

Defined in: soroban/footprint-diff.ts:97

Decoded value before the change, or `null` when the entry did not exist.

***

### key

> **key**: [`DecodedFootprintKey`](DecodedFootprintKey.md)

Defined in: soroban/footprint-diff.ts:95

Decoded ledger key that was changed.

***

### type

> **type**: `"created"` \| `"updated"` \| `"deleted"` \| `"restored"` \| `"state"`

Defined in: soroban/footprint-diff.ts:93

Change type reported by the simulation.
