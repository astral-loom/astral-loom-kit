[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / InvokeContractParams

# Interface: InvokeContractParams

Defined in: soroban/helpers.ts:45

## Extends

- [`CommonTxParams`](CommonTxParams.md)

## Extended by

- [`PrepareContractTxParams`](PrepareContractTxParams.md)

## Properties

### args?

> `optional` **args?**: `ScVal`[]

Defined in: soroban/helpers.ts:48

***

### contractId

> **contractId**: `string`

Defined in: soroban/helpers.ts:46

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

### method

> **method**: `string`

Defined in: soroban/helpers.ts:47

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
