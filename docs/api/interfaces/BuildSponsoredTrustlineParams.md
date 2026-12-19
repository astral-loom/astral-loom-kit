[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / BuildSponsoredTrustlineParams

# Interface: BuildSponsoredTrustlineParams

Defined in: transactions/sponsorship.ts:97

## Extends

- `Omit`\<[`BuildSponsoredTransactionParams`](BuildSponsoredTransactionParams.md), `"operations"`\>

## Properties

### asset

> **asset**: `Asset` \| `LiquidityPoolAsset`

Defined in: transactions/sponsorship.ts:101

***

### fee?

> `optional` **fee?**: `string`

Defined in: transactions/helpers.ts:128

#### Inherited from

[`CommonTxParams`](CommonTxParams.md).[`fee`](CommonTxParams.md#fee)

***

### limit?

> `optional` **limit?**: `string`

Defined in: transactions/sponsorship.ts:102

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

### sponsor

> **sponsor**: `string`

Defined in: transactions/sponsorship.ts:26

#### Inherited from

[`BuildSponsoredTransactionParams`](BuildSponsoredTransactionParams.md).[`sponsor`](BuildSponsoredTransactionParams.md#sponsor)

***

### sponsoredAccount

> **sponsoredAccount**: `string`

Defined in: transactions/sponsorship.ts:27

#### Inherited from

[`BuildSponsoredTransactionParams`](BuildSponsoredTransactionParams.md).[`sponsoredAccount`](BuildSponsoredTransactionParams.md#sponsoredaccount)

***

### sponsorSequence

> **sponsorSequence**: `string`

Defined in: transactions/sponsorship.ts:28

#### Inherited from

[`BuildSponsoredTransactionParams`](BuildSponsoredTransactionParams.md).[`sponsorSequence`](BuildSponsoredTransactionParams.md#sponsorsequence)

***

### timeout?

> `optional` **timeout?**: `number`

Defined in: transactions/helpers.ts:130

Transaction timeout in seconds. Defaults to 180s. Pass 0 for infinite timeout.

#### Inherited from

[`CommonTxParams`](CommonTxParams.md).[`timeout`](CommonTxParams.md#timeout)
