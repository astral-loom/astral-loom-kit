[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / SorobanTotalFeeEstimate

# Interface: SorobanTotalFeeEstimate

Defined in: transactions/fee-advisor.ts:78

## Properties

### bufferedResourceFeeStroops

> **bufferedResourceFeeStroops**: `bigint`

Defined in: transactions/fee-advisor.ts:88

Buffered total resource fee (minimum + headroom) in stroops.

***

### capped

> **capped**: `boolean`

Defined in: transactions/fee-advisor.ts:94

True when the cap reduced the recommendation.

***

### inclusionFeeStroops

> **inclusionFeeStroops**: `bigint`

Defined in: transactions/fee-advisor.ts:82

Classic inclusion fee for the single Soroban operation (stroops).

***

### minResourceFeeStroops

> **minResourceFeeStroops**: `bigint`

Defined in: transactions/fee-advisor.ts:84

Minimum Soroban resource fee reported by simulation (stroops).

***

### networkCongested

> **networkCongested**: `boolean`

Defined in: transactions/fee-advisor.ts:95

***

### percentile

> **percentile**: `"p50"` \| `"p90"` \| `"p99"`

Defined in: transactions/fee-advisor.ts:80

***

### resourceHeadroomBps

> **resourceHeadroomBps**: `number`

Defined in: transactions/fee-advisor.ts:86

Headroom buffer applied to the resource fee (basis points).

***

### tier

> **tier**: [`FeeTier`](../type-aliases/FeeTier.md)

Defined in: transactions/fee-advisor.ts:79

***

### totalFeeStroops

> **totalFeeStroops**: `bigint`

Defined in: transactions/fee-advisor.ts:92

Final recommended total fee after applying `maxFeeCapStroops`.

***

### uncappedTotalFeeStroops

> **uncappedTotalFeeStroops**: `bigint`

Defined in: transactions/fee-advisor.ts:90

Combined uncapped total (inclusion + buffered resource) in stroops.
