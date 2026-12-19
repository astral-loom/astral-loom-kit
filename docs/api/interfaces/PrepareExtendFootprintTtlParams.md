[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / PrepareExtendFootprintTtlParams

# Interface: PrepareExtendFootprintTtlParams

Defined in: soroban/helpers.ts:643

## Extends

- [`BuildExtendFootprintTtlParams`](BuildExtendFootprintTtlParams.md)

## Properties

### entries?

> `optional` **entries?**: [`ExtendFootprintEntry`](ExtendFootprintEntry.md)[]

Defined in: soroban/helpers.ts:514

Ergonomic alternative to `ledgerKeys`.

#### Inherited from

[`BuildExtendFootprintTtlParams`](BuildExtendFootprintTtlParams.md).[`entries`](BuildExtendFootprintTtlParams.md#entries)

***

### extendTo

> **extendTo**: `number`

Defined in: soroban/helpers.ts:516

Number of ledgers to extend the TTL to. Must be positive.

#### Inherited from

[`BuildExtendFootprintTtlParams`](BuildExtendFootprintTtlParams.md).[`extendTo`](BuildExtendFootprintTtlParams.md#extendto)

***

### fee?

> `optional` **fee?**: `string`

Defined in: transactions/helpers.ts:128

#### Inherited from

[`BuildExtendFootprintTtlParams`](BuildExtendFootprintTtlParams.md).[`fee`](BuildExtendFootprintTtlParams.md#fee)

***

### hooks?

> `optional` **hooks?**: [`StellarKitHooks`](StellarKitHooks.md)

Defined in: soroban/helpers.ts:646

***

### ledgerKeys?

> `optional` **ledgerKeys?**: `LedgerKey`[]

Defined in: soroban/helpers.ts:512

Raw ledger keys whose TTL should be extended.

#### Inherited from

[`BuildExtendFootprintTtlParams`](BuildExtendFootprintTtlParams.md).[`ledgerKeys`](BuildExtendFootprintTtlParams.md#ledgerkeys)

***

### memo?

> `optional` **memo?**: `Memo`\<`MemoType`\>

Defined in: transactions/helpers.ts:132

Optional Stellar transaction memo.

#### Inherited from

[`BuildExtendFootprintTtlParams`](BuildExtendFootprintTtlParams.md).[`memo`](BuildExtendFootprintTtlParams.md#memo)

***

### network

> **network**: [`CustomNetworkName`](../type-aliases/CustomNetworkName.md)

Defined in: transactions/helpers.ts:127

#### Inherited from

[`BuildExtendFootprintTtlParams`](BuildExtendFootprintTtlParams.md).[`network`](BuildExtendFootprintTtlParams.md#network)

***

### preconditions?

> `optional` **preconditions?**: [`TransactionPreconditionsInput`](TransactionPreconditionsInput.md)

Defined in: transactions/helpers.ts:134

Optional CAP-21 transaction preconditions.

#### Inherited from

[`BuildExtendFootprintTtlParams`](BuildExtendFootprintTtlParams.md).[`preconditions`](BuildExtendFootprintTtlParams.md#preconditions)

***

### rpcUrl?

> `optional` **rpcUrl?**: `string`

Defined in: soroban/helpers.ts:517

#### Inherited from

[`BuildExtendFootprintTtlParams`](BuildExtendFootprintTtlParams.md).[`rpcUrl`](BuildExtendFootprintTtlParams.md#rpcurl)

***

### server?

> `optional` **server?**: `RpcServer`

Defined in: soroban/helpers.ts:518

#### Inherited from

[`BuildExtendFootprintTtlParams`](BuildExtendFootprintTtlParams.md).[`server`](BuildExtendFootprintTtlParams.md#server)

***

### signal?

> `optional` **signal?**: `AbortSignal`

Defined in: soroban/helpers.ts:644

***

### source

> **source**: `string`

Defined in: transactions/helpers.ts:125

#### Inherited from

[`BuildExtendFootprintTtlParams`](BuildExtendFootprintTtlParams.md).[`source`](BuildExtendFootprintTtlParams.md#source)

***

### sourceSequence

> **sourceSequence**: `string`

Defined in: transactions/helpers.ts:126

#### Inherited from

[`BuildExtendFootprintTtlParams`](BuildExtendFootprintTtlParams.md).[`sourceSequence`](BuildExtendFootprintTtlParams.md#sourcesequence)

***

### timeout?

> `optional` **timeout?**: `number`

Defined in: transactions/helpers.ts:130

Transaction timeout in seconds. Defaults to 180s. Pass 0 for infinite timeout.

#### Inherited from

[`BuildExtendFootprintTtlParams`](BuildExtendFootprintTtlParams.md).[`timeout`](BuildExtendFootprintTtlParams.md#timeout)

***

### timeoutMs?

> `optional` **timeoutMs?**: `number`

Defined in: soroban/helpers.ts:645
