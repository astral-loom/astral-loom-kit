[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / ClassicFeeEstimate

# Interface: ClassicFeeEstimate

Defined in: transactions/fee-advisor.ts:45

## Properties

### capped

> **capped**: `boolean`

Defined in: transactions/fee-advisor.ts:55

True when the cap reduced the recommendation.

***

### feePerOpStroops

> **feePerOpStroops**: `bigint`

Defined in: transactions/fee-advisor.ts:49

Recommended fee per operation in stroops after applying the cap.

***

### networkCongested

> **networkCongested**: `boolean`

Defined in: transactions/fee-advisor.ts:59

True when the network is currently congested.

***

### opCount

> **opCount**: `number`

Defined in: transactions/fee-advisor.ts:47

***

### percentile

> **percentile**: `"p50"` \| `"p90"` \| `"p99"`

Defined in: transactions/fee-advisor.ts:57

Horizon percentile used for this tier.

***

### tier

> **tier**: [`FeeTier`](../type-aliases/FeeTier.md)

Defined in: transactions/fee-advisor.ts:46

***

### totalFeeStroops

> **totalFeeStroops**: `bigint`

Defined in: transactions/fee-advisor.ts:51

Recommended total classic inclusion fee in stroops after applying the cap.

***

### uncappedTotalFeeStroops

> **uncappedTotalFeeStroops**: `bigint`

Defined in: transactions/fee-advisor.ts:53

Uncapped total classic fee before `maxFeeCapStroops` is applied.
