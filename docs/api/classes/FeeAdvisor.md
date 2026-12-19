[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / FeeAdvisor

# Class: FeeAdvisor

Defined in: transactions/fee-advisor.ts:179

Recommends resilient transaction fees for classic and Soroban transactions by
combining Horizon `feeStats()` percentiles with Soroban resource-fee headroom
and a configurable surge cap. All fee math uses `BigInt` stroops.

## Constructors

### Constructor

> **new FeeAdvisor**(`options?`): `FeeAdvisor`

Defined in: transactions/fee-advisor.ts:185

#### Parameters

##### options?

[`FeeAdvisorOptions`](../interfaces/FeeAdvisorOptions.md) = `{}`

#### Returns

`FeeAdvisor`

## Methods

### estimateClassicFee()

> **estimateClassicFee**(`params`): `Promise`\<[`ClassicFeeEstimate`](../interfaces/ClassicFeeEstimate.md)\>

Defined in: transactions/fee-advisor.ts:265

Estimates a classic transaction fee in stroops for the requested tier,
capped at `maxFeeCapStroops`.

#### Parameters

##### params

[`ClassicFeeEstimateParams`](../interfaces/ClassicFeeEstimateParams.md)

#### Returns

`Promise`\<[`ClassicFeeEstimate`](../interfaces/ClassicFeeEstimate.md)\>

***

### estimateSorobanTotalFee()

> **estimateSorobanTotalFee**(`params`): `Promise`\<[`SorobanTotalFeeEstimate`](../interfaces/SorobanTotalFeeEstimate.md)\>

Defined in: transactions/fee-advisor.ts:299

Combines the classic inclusion fee for a single Soroban operation with a
buffered Soroban resource fee, then applies `maxFeeCapStroops`.

#### Parameters

##### params

[`SorobanTotalFeeEstimateParams`](../interfaces/SorobanTotalFeeEstimateParams.md)

#### Returns

`Promise`\<[`SorobanTotalFeeEstimate`](../interfaces/SorobanTotalFeeEstimate.md)\>

***

### isNetworkCongested()

> **isNetworkCongested**(): `Promise`\<`boolean`\>

Defined in: transactions/fee-advisor.ts:346

Returns true when Horizon reports high ledger capacity usage (or, as a
fallback, when the p90 fee is more than double the base fee).

#### Returns

`Promise`\<`boolean`\>
