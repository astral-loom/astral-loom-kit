[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / PrepareSmartAccountTxParams

# Interface: PrepareSmartAccountTxParams

Defined in: soroban/smart-account.ts:146

## Extends

- [`PrepareContractTxParams`](PrepareContractTxParams.md)

## Properties

### args?

> `optional` **args?**: `ScVal`[]

Defined in: soroban/helpers.ts:48

#### Inherited from

[`PrepareContractTxParams`](PrepareContractTxParams.md).[`args`](PrepareContractTxParams.md#args)

***

### contractAccountId

> **contractAccountId**: `string`

Defined in: soroban/smart-account.ts:148

Smart-account contract address (`C...`) that signs the invocation.

***

### contractId

> **contractId**: `string`

Defined in: soroban/helpers.ts:46

#### Inherited from

[`PrepareContractTxParams`](PrepareContractTxParams.md).[`contractId`](PrepareContractTxParams.md#contractid)

***

### expirationLedger

> **expirationLedger**: `number`

Defined in: soroban/smart-account.ts:154

Ledger sequence after which the smart-account signature expires.

***

### fee?

> `optional` **fee?**: `string`

Defined in: transactions/helpers.ts:128

#### Inherited from

[`PrepareContractTxParams`](PrepareContractTxParams.md).[`fee`](PrepareContractTxParams.md#fee)

***

### hooks?

> `optional` **hooks?**: [`StellarKitHooks`](StellarKitHooks.md)

Defined in: soroban/helpers.ts:333

#### Inherited from

[`PrepareContractTxParams`](PrepareContractTxParams.md).[`hooks`](PrepareContractTxParams.md#hooks)

***

### memo?

> `optional` **memo?**: `Memo`\<`MemoType`\>

Defined in: transactions/helpers.ts:132

Optional Stellar transaction memo.

#### Inherited from

[`PrepareContractTxParams`](PrepareContractTxParams.md).[`memo`](PrepareContractTxParams.md#memo)

***

### method

> **method**: `string`

Defined in: soroban/helpers.ts:47

#### Inherited from

[`PrepareContractTxParams`](PrepareContractTxParams.md).[`method`](PrepareContractTxParams.md#method)

***

### network

> **network**: [`CustomNetworkName`](../type-aliases/CustomNetworkName.md)

Defined in: transactions/helpers.ts:127

#### Inherited from

[`PrepareContractTxParams`](PrepareContractTxParams.md).[`network`](PrepareContractTxParams.md#network)

***

### nonce

> **nonce**: `string` \| `number` \| `bigint`

Defined in: soroban/smart-account.ts:152

Smart-account nonce (int64).

***

### preconditions?

> `optional` **preconditions?**: [`TransactionPreconditionsInput`](TransactionPreconditionsInput.md)

Defined in: transactions/helpers.ts:134

Optional CAP-21 transaction preconditions.

#### Inherited from

[`PrepareContractTxParams`](PrepareContractTxParams.md).[`preconditions`](PrepareContractTxParams.md#preconditions)

***

### rootInvocation?

> `optional` **rootInvocation?**: `SorobanAuthorizedInvocation`

Defined in: soroban/smart-account.ts:156

Optional custom root invocation. Defaults to the root contract call itself.

***

### rpcUrl?

> `optional` **rpcUrl?**: `string`

Defined in: soroban/helpers.ts:329

#### Inherited from

[`PrepareContractTxParams`](PrepareContractTxParams.md).[`rpcUrl`](PrepareContractTxParams.md#rpcurl)

***

### server?

> `optional` **server?**: `RpcServer`

Defined in: soroban/helpers.ts:330

#### Inherited from

[`PrepareContractTxParams`](PrepareContractTxParams.md).[`server`](PrepareContractTxParams.md#server)

***

### signal?

> `optional` **signal?**: `AbortSignal`

Defined in: soroban/helpers.ts:331

#### Inherited from

[`PrepareContractTxParams`](PrepareContractTxParams.md).[`signal`](PrepareContractTxParams.md#signal)

***

### signatureScVal

> **signatureScVal**: `ScVal`

Defined in: soroban/smart-account.ts:150

Custom smart-account signature payload encoded as `xdr.ScVal`.

***

### source

> **source**: `string`

Defined in: transactions/helpers.ts:125

#### Inherited from

[`PrepareContractTxParams`](PrepareContractTxParams.md).[`source`](PrepareContractTxParams.md#source)

***

### sourceSequence

> **sourceSequence**: `string`

Defined in: transactions/helpers.ts:126

#### Inherited from

[`PrepareContractTxParams`](PrepareContractTxParams.md).[`sourceSequence`](PrepareContractTxParams.md#sourcesequence)

***

### timeout?

> `optional` **timeout?**: `number`

Defined in: transactions/helpers.ts:130

Transaction timeout in seconds. Defaults to 180s. Pass 0 for infinite timeout.

#### Inherited from

[`PrepareContractTxParams`](PrepareContractTxParams.md).[`timeout`](PrepareContractTxParams.md#timeout)

***

### timeoutMs?

> `optional` **timeoutMs?**: `number`

Defined in: soroban/helpers.ts:332

#### Inherited from

[`PrepareContractTxParams`](PrepareContractTxParams.md).[`timeoutMs`](PrepareContractTxParams.md#timeoutms)
