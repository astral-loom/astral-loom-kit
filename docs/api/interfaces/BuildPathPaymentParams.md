[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / BuildPathPaymentParams

# Interface: BuildPathPaymentParams

Defined in: transactions/helpers.ts:370

## Extends

- [`CommonTxParams`](CommonTxParams.md)

## Properties

### destAmount

> **destAmount**: `string`

Defined in: transactions/helpers.ts:377

***

### destAssetCode

> **destAssetCode**: `string`

Defined in: transactions/helpers.ts:375

***

### destAssetIssuer?

> `optional` **destAssetIssuer?**: `string`

Defined in: transactions/helpers.ts:376

***

### destination

> **destination**: `string`

Defined in: transactions/helpers.ts:374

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

### path?

> `optional` **path?**: `Asset`[]

Defined in: transactions/helpers.ts:378

***

### preconditions?

> `optional` **preconditions?**: [`TransactionPreconditionsInput`](TransactionPreconditionsInput.md)

Defined in: transactions/helpers.ts:134

Optional CAP-21 transaction preconditions.

#### Inherited from

[`CommonTxParams`](CommonTxParams.md).[`preconditions`](CommonTxParams.md#preconditions)

***

### sendAssetCode

> **sendAssetCode**: `string`

Defined in: transactions/helpers.ts:371

***

### sendAssetIssuer?

> `optional` **sendAssetIssuer?**: `string`

Defined in: transactions/helpers.ts:372

***

### sendMax

> **sendMax**: `string`

Defined in: transactions/helpers.ts:373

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
