[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / PrepareContractTxParams

# Interface: PrepareContractTxParams

Defined in: soroban/helpers.ts:328

## Extends

- [`InvokeContractParams`](InvokeContractParams.md)

## Extended by

- [`PrepareAndRestoreContractTxParams`](PrepareAndRestoreContractTxParams.md)
- [`PrepareSmartAccountTxParams`](PrepareSmartAccountTxParams.md)

## Properties

### args?

> `optional` **args?**: `ScVal`[]

Defined in: soroban/helpers.ts:48

#### Inherited from

[`InvokeContractParams`](InvokeContractParams.md).[`args`](InvokeContractParams.md#args)

***

### contractId

> **contractId**: `string`

Defined in: soroban/helpers.ts:46

#### Inherited from

[`InvokeContractParams`](InvokeContractParams.md).[`contractId`](InvokeContractParams.md#contractid)

***

### fee?

> `optional` **fee?**: `string`

Defined in: transactions/helpers.ts:128

#### Inherited from

[`InvokeContractParams`](InvokeContractParams.md).[`fee`](InvokeContractParams.md#fee)

***

### hooks?

> `optional` **hooks?**: [`StellarKitHooks`](StellarKitHooks.md)

Defined in: soroban/helpers.ts:333

***

### memo?

> `optional` **memo?**: `Memo`\<`MemoType`\>

Defined in: transactions/helpers.ts:132

Optional Stellar transaction memo.

#### Inherited from

[`InvokeContractParams`](InvokeContractParams.md).[`memo`](InvokeContractParams.md#memo)

***

### method

> **method**: `string`

Defined in: soroban/helpers.ts:47

#### Inherited from

[`InvokeContractParams`](InvokeContractParams.md).[`method`](InvokeContractParams.md#method)

***

### network

> **network**: [`CustomNetworkName`](../type-aliases/CustomNetworkName.md)

Defined in: transactions/helpers.ts:127

#### Inherited from

[`InvokeContractParams`](InvokeContractParams.md).[`network`](InvokeContractParams.md#network)

***

### preconditions?

> `optional` **preconditions?**: [`TransactionPreconditionsInput`](TransactionPreconditionsInput.md)

Defined in: transactions/helpers.ts:134

Optional CAP-21 transaction preconditions.

#### Inherited from

[`InvokeContractParams`](InvokeContractParams.md).[`preconditions`](InvokeContractParams.md#preconditions)

***

### rpcUrl?

> `optional` **rpcUrl?**: `string`

Defined in: soroban/helpers.ts:329

***

### server?

> `optional` **server?**: `RpcServer`

Defined in: soroban/helpers.ts:330

***

### signal?

> `optional` **signal?**: `AbortSignal`

Defined in: soroban/helpers.ts:331

***

### source

> **source**: `string`

Defined in: transactions/helpers.ts:125

#### Inherited from

[`InvokeContractParams`](InvokeContractParams.md).[`source`](InvokeContractParams.md#source)

***

### sourceSequence

> **sourceSequence**: `string`

Defined in: transactions/helpers.ts:126

#### Inherited from

[`InvokeContractParams`](InvokeContractParams.md).[`sourceSequence`](InvokeContractParams.md#sourcesequence)

***

### timeout?

> `optional` **timeout?**: `number`

Defined in: transactions/helpers.ts:130

Transaction timeout in seconds. Defaults to 180s. Pass 0 for infinite timeout.

#### Inherited from

[`InvokeContractParams`](InvokeContractParams.md).[`timeout`](InvokeContractParams.md#timeout)

***

### timeoutMs?

> `optional` **timeoutMs?**: `number`

Defined in: soroban/helpers.ts:332
