[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / BuildSponsoredTransactionParams

# Interface: BuildSponsoredTransactionParams

Defined in: transactions/sponsorship.ts:22

## Extends

- `Omit`\<[`CommonTxParams`](CommonTxParams.md), `"source"` \| `"sourceSequence"`\>

## Properties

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

### operations

> **operations**: readonly `Operation`[]

Defined in: transactions/sponsorship.ts:29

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

***

### sponsoredAccount

> **sponsoredAccount**: `string`

Defined in: transactions/sponsorship.ts:27

***

### sponsorSequence

> **sponsorSequence**: `string`

Defined in: transactions/sponsorship.ts:28

***

### timeout?

> `optional` **timeout?**: `number`

Defined in: transactions/helpers.ts:130

Transaction timeout in seconds. Defaults to 180s. Pass 0 for infinite timeout.

#### Inherited from

[`CommonTxParams`](CommonTxParams.md).[`timeout`](CommonTxParams.md#timeout)
