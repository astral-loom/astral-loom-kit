[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / BuildSetOptionsParams

# Interface: BuildSetOptionsParams

Defined in: transactions/account-ops.ts:69

## Extends

- [`CommonTxParams`](CommonTxParams.md)

## Properties

### clearFlags?

> `optional` **clearFlags?**: `number` \| [`SetOptionsFlags`](SetOptionsFlags.md)

Defined in: transactions/account-ops.ts:77

***

### fee?

> `optional` **fee?**: `string`

Defined in: transactions/helpers.ts:128

#### Inherited from

[`CommonTxParams`](CommonTxParams.md).[`fee`](CommonTxParams.md#fee)

***

### highThreshold?

> `optional` **highThreshold?**: `number`

Defined in: transactions/account-ops.ts:73

***

### homeDomain?

> `optional` **homeDomain?**: `string`

Defined in: transactions/account-ops.ts:74

***

### lowThreshold?

> `optional` **lowThreshold?**: `number`

Defined in: transactions/account-ops.ts:71

***

### masterWeight?

> `optional` **masterWeight?**: `number`

Defined in: transactions/account-ops.ts:70

***

### medThreshold?

> `optional` **medThreshold?**: `number`

Defined in: transactions/account-ops.ts:72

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

### setFlags?

> `optional` **setFlags?**: `number` \| [`SetOptionsFlags`](SetOptionsFlags.md)

Defined in: transactions/account-ops.ts:76

***

### signer?

> `optional` **signer?**: [`SetOptionsSigner`](SetOptionsSigner.md)

Defined in: transactions/account-ops.ts:75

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
