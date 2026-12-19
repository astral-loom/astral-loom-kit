[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / DecodedFootprintKey

# Interface: DecodedFootprintKey

Defined in: soroban/footprint-diff.ts:55

A human-readable decoded ledger key from a simulation footprint or state change.

## Example

```ts
import type { DecodedFootprintKey } from 'astral-loom-kit';

const key: DecodedFootprintKey = {
  type: 'persistent',
  contractId: 'CADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQP5KR',
  key: 'counter',
};
```

## Properties

### accountId?

> `optional` **accountId?**: `string`

Defined in: soroban/footprint-diff.ts:61

Account public key (G...) for account and trustline keys.

***

### address?

> `optional` **address?**: `string`

Defined in: soroban/footprint-diff.ts:63

Account or contract address for account-based keys.

***

### asset?

> `optional` **asset?**: `string`

Defined in: soroban/footprint-diff.ts:69

Human-readable asset for trustline keys, for example `USDC:G...` or `native`.

***

### contractId?

> `optional` **contractId?**: `string`

Defined in: soroban/footprint-diff.ts:59

Contract address (C...) for contract data and contract code keys when available.

***

### details?

> `optional` **details?**: `Record`\<`string`, `unknown`\>

Defined in: soroban/footprint-diff.ts:73

Additional decoded fields for other ledger key types.

***

### durability?

> `optional` **durability?**: `"persistent"` \| `"temporary"`

Defined in: soroban/footprint-diff.ts:67

Durability of a contract data entry.

***

### hash?

> `optional` **hash?**: `string`

Defined in: soroban/footprint-diff.ts:71

Hex-encoded hash for contract code, TTL or pool keys.

***

### key?

> `optional` **key?**: `unknown`

Defined in: soroban/footprint-diff.ts:65

Decoded ScVal key for contract data entries.

***

### type

> **type**: [`FootprintKeyType`](../type-aliases/FootprintKeyType.md)

Defined in: soroban/footprint-diff.ts:57

Classification of the ledger key.
