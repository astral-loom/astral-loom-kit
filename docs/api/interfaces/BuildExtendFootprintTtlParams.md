[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / BuildExtendFootprintTtlParams

# Interface: BuildExtendFootprintTtlParams

Defined in: soroban/helpers.ts:510

## Extends

- [`CommonTxParams`](CommonTxParams.md)

## Extended by

- [`PrepareExtendFootprintTtlParams`](PrepareExtendFootprintTtlParams.md)

## Properties

### entries?

> `optional` **entries?**: [`ExtendFootprintEntry`](ExtendFootprintEntry.md)[]

Defined in: soroban/helpers.ts:514

Ergonomic alternative to `ledgerKeys`.

***

### extendTo

> **extendTo**: `number`

Defined in: soroban/helpers.ts:516

Number of ledgers to extend the TTL to. Must be positive.

***

### fee?

> `optional` **fee?**: `string`

Defined in: transactions/helpers.ts:128

#### Inherited from

[`CommonTxParams`](CommonTxParams.md).[`fee`](CommonTxParams.md#fee)

***

### ledgerKeys?

> `optional` **ledgerKeys?**: `LedgerKey`[]

Defined in: soroban/helpers.ts:512

Raw ledger keys whose TTL should be extended.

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

### rpcUrl?

> `optional` **rpcUrl?**: `string`

Defined in: soroban/helpers.ts:517

***

### server?

> `optional` **server?**: `RpcServer`

Defined in: soroban/helpers.ts:518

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
