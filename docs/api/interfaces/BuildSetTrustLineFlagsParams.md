[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / BuildSetTrustLineFlagsParams

# Interface: BuildSetTrustLineFlagsParams

Defined in: transactions/issuer.ts:55

## Extends

- [`CommonTxParams`](CommonTxParams.md)

## Properties

### asset

> **asset**: `Asset`

Defined in: transactions/issuer.ts:56

***

### clear?

> `optional` **clear?**: `Partial`\<`Record`\<[`TrustLineFlag`](../type-aliases/TrustLineFlag.md), `boolean`\>\>

Defined in: transactions/issuer.ts:59

***

### fee?

> `optional` **fee?**: `string`

Defined in: transactions/helpers.ts:128

#### Inherited from

[`CommonTxParams`](CommonTxParams.md).[`fee`](CommonTxParams.md#fee)

***

### memo?

> `optional` **memo?**: `Memo`\<`MemoType`\>

Defined in: transactions/helpers.ts:132

Optional Stellar transaction memo.

#### Inherited from

[`CommonTxParams`](CommonTxParams.md).[`memo`](CommonTxParams.md#memo)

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

### set?

> `optional` **set?**: `Partial`\<`Record`\<[`TrustLineFlag`](../type-aliases/TrustLineFlag.md), `boolean`\>\>

Defined in: transactions/issuer.ts:58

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

***

### trustor

> **trustor**: `string`

Defined in: transactions/issuer.ts:57
