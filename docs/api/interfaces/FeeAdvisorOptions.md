[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / FeeAdvisorOptions

# Interface: FeeAdvisorOptions

Defined in: transactions/fee-advisor.ts:21

## Properties

### allowHttp?

> `optional` **allowHttp?**: `boolean`

Defined in: transactions/fee-advisor.ts:27

Explicitly allow plain HTTP Horizon endpoints (defaults to false).

***

### cacheTtlMs?

> `optional` **cacheTtlMs?**: `number`

Defined in: transactions/fee-advisor.ts:33

Short time-to-live for cached Horizon `feeStats()` responses in milliseconds.

***

### congestionThreshold?

> `optional` **congestionThreshold?**: `number`

Defined in: transactions/fee-advisor.ts:35

Ledger capacity usage ratio at or above which the network is considered congested.

***

### horizonUrl?

> `optional` **horizonUrl?**: `string`

Defined in: transactions/fee-advisor.ts:25

Optional custom Horizon URL override.

***

### maxFeeCapStroops?

> `optional` **maxFeeCapStroops?**: `string` \| `number` \| `bigint`

Defined in: transactions/fee-advisor.ts:31

Maximum total fee recommendation in stroops. Defaults to 10,000,000 stroops (1 XLM).

***

### network?

> `optional` **network?**: [`NetworkName`](../type-aliases/NetworkName.md)

Defined in: transactions/fee-advisor.ts:23

Network used to create a Horizon server when `server` is not provided.

***

### now?

> `optional` **now?**: () => `number`

Defined in: transactions/fee-advisor.ts:37

Optional clock for deterministic cache testing.

#### Returns

`number`

***

### server?

> `optional` **server?**: `HorizonServer`

Defined in: transactions/fee-advisor.ts:29

Optional preconfigured Horizon server (useful for tests or custom transports).
