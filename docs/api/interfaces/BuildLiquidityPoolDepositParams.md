[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / BuildLiquidityPoolDepositParams

# Interface: BuildLiquidityPoolDepositParams

Defined in: transactions/amm.ts:72

## Extends

- [`CommonTxParams`](CommonTxParams.md)

## Properties

### assetA

> **assetA**: `Asset`

Defined in: transactions/amm.ts:73

***

### assetB

> **assetB**: `Asset`

Defined in: transactions/amm.ts:74

***

### fee?

> `optional` **fee?**: `string`

Defined in: transactions/helpers.ts:128

#### Inherited from

[`CommonTxParams`](CommonTxParams.md).[`fee`](CommonTxParams.md#fee)

***

### maxAmountA

> **maxAmountA**: `string`

Defined in: transactions/amm.ts:75

***

### maxAmountB

> **maxAmountB**: `string`

Defined in: transactions/amm.ts:76

***

### maxPrice

> **maxPrice**: [`AmmPrice`](../type-aliases/AmmPrice.md)

Defined in: transactions/amm.ts:79

***

### memo?

> `optional` **memo?**: `Memo`\<`MemoType`\>

Defined in: transactions/helpers.ts:132

Optional Stellar transaction memo.

#### Inherited from

[`CommonTxParams`](CommonTxParams.md).[`memo`](CommonTxParams.md#memo)

***

### minPrice

> **minPrice**: [`AmmPrice`](../type-aliases/AmmPrice.md)

Defined in: transactions/amm.ts:78

Bounds for caller assetA / assetB; reciprocated when canonical order is reversed.

***

### network

> **network**: [`CustomNetworkName`](../type-aliases/CustomNetworkName.md)

Defined in: transactions/helpers.ts:127

#### Inherited from

[`CommonTxParams`](CommonTxParams.md).[`network`](CommonTxParams.md#network)

***

### preconditions?

> `optional` **preconditions?**: [`TransactionPreconditionsInput`](TransactionPreconditionsInput.md)

Defined in: transactions/helpers.ts:134

Optional CAP-21 transaction preconditions.

#### Inherited from

[`CommonTxParams`](CommonTxParams.md).[`preconditions`](CommonTxParams.md#preconditions)

***

### source

> **source**: `string`

Defined in: transactions/helpers.ts:125

#### Inherited from

[`CommonTxParams`](CommonTxParams.md).[`source`](CommonTxParams.md#source)

***

### sourceSequence

> **sourceSequence**: `string`

Defined in: transactions/helpers.ts:126

#### Inherited from

[`CommonTxParams`](CommonTxParams.md).[`sourceSequence`](CommonTxParams.md#sourcesequence)

***

### timeout?

> `optional` **timeout?**: `number`

Defined in: transactions/helpers.ts:130

Transaction timeout in seconds. Defaults to 180s. Pass 0 for infinite timeout.

#### Inherited from

[`CommonTxParams`](CommonTxParams.md).[`timeout`](CommonTxParams.md#timeout)
