[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / BuildBatchPaymentChunkedParams

# Interface: BuildBatchPaymentChunkedParams

Defined in: transactions/helpers.ts:301

## Extends

- [`BuildBatchPaymentParams`](BuildBatchPaymentParams.md)

## Properties

### assetCode

> **assetCode**: `string`

Defined in: transactions/helpers.ts:248

#### Inherited from

[`BuildBatchPaymentParams`](BuildBatchPaymentParams.md).[`assetCode`](BuildBatchPaymentParams.md#assetcode)

***

### assetIssuer?

> `optional` **assetIssuer?**: `string`

Defined in: transactions/helpers.ts:249

#### Inherited from

[`BuildBatchPaymentParams`](BuildBatchPaymentParams.md).[`assetIssuer`](BuildBatchPaymentParams.md#assetissuer)

***

### chunkSize?

> `optional` **chunkSize?**: `number`

Defined in: transactions/helpers.ts:303

Operations per transaction, from 1 to 100. Defaults to 100.

***

### destinations

> **destinations**: [`BatchPaymentDestination`](BatchPaymentDestination.md)[]

Defined in: transactions/helpers.ts:250

#### Inherited from

[`BuildBatchPaymentParams`](BuildBatchPaymentParams.md).[`destinations`](BuildBatchPaymentParams.md#destinations)

***

### fee?

> `optional` **fee?**: `string`

Defined in: transactions/helpers.ts:128

#### Inherited from

[`BuildBatchPaymentParams`](BuildBatchPaymentParams.md).[`fee`](BuildBatchPaymentParams.md#fee)

***

### memo?

> `optional` **memo?**: `Memo`\<`MemoType`\>

Defined in: transactions/helpers.ts:132

Optional Stellar transaction memo.

#### Inherited from

[`BuildBatchPaymentParams`](BuildBatchPaymentParams.md).[`memo`](BuildBatchPaymentParams.md#memo)

***

### network

> **network**: [`CustomNetworkName`](../type-aliases/CustomNetworkName.md)

Defined in: transactions/helpers.ts:127

#### Inherited from

[`BuildBatchPaymentParams`](BuildBatchPaymentParams.md).[`network`](BuildBatchPaymentParams.md#network)

***

### preconditions?

> `optional` **preconditions?**: [`TransactionPreconditionsInput`](TransactionPreconditionsInput.md)

Defined in: transactions/helpers.ts:134

Optional CAP-21 transaction preconditions.

#### Inherited from

[`BuildBatchPaymentParams`](BuildBatchPaymentParams.md).[`preconditions`](BuildBatchPaymentParams.md#preconditions)

***

### source

> **source**: `string`

Defined in: transactions/helpers.ts:125

#### Inherited from

[`BuildBatchPaymentParams`](BuildBatchPaymentParams.md).[`source`](BuildBatchPaymentParams.md#source)

***

### sourceSequence

> **sourceSequence**: `string`

Defined in: transactions/helpers.ts:126

#### Inherited from

[`BuildBatchPaymentParams`](BuildBatchPaymentParams.md).[`sourceSequence`](BuildBatchPaymentParams.md#sourcesequence)

***

### timeout?

> `optional` **timeout?**: `number`

Defined in: transactions/helpers.ts:130

Transaction timeout in seconds. Defaults to 180s. Pass 0 for infinite timeout.

#### Inherited from

[`BuildBatchPaymentParams`](BuildBatchPaymentParams.md).[`timeout`](BuildBatchPaymentParams.md#timeout)
