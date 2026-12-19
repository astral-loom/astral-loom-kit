[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / TransactionPipeline

# Class: TransactionPipeline

Defined in: transactions/pipeline.ts:27

Fluent unsigned builder. Each build uses a fresh Account, so repeated builds keep the sequence.

## Constructors

### Constructor

> **new TransactionPipeline**(`params`): `TransactionPipeline`

Defined in: transactions/pipeline.ts:31

#### Parameters

##### params

[`CommonTxParams`](../interfaces/CommonTxParams.md)

#### Returns

`TransactionPipeline`

## Methods

### addOperation()

> **addOperation**(`operation`): `this`

Defined in: transactions/pipeline.ts:59

#### Parameters

##### operation

`Operation`

#### Returns

`this`

***

### build()

> **build**(): `Transaction`

Defined in: transactions/pipeline.ts:122

#### Returns

`Transaction`

***

### createAccount()

> **createAccount**(`params`): `this`

Defined in: transactions/pipeline.ts:94

#### Parameters

##### params

`CreateAccount`

#### Returns

`this`

***

### invokeContract()

> **invokeContract**(`params`): `this`

Defined in: transactions/pipeline.ts:111

#### Parameters

##### params

###### args?

`ScVal`[]

###### contractId

`string`

###### method

`string`

#### Returns

`this`

***

### manageData()

> **manageData**(`params`): `this`

Defined in: transactions/pipeline.ts:105

#### Parameters

##### params

`ManageDataOpts`

#### Returns

`this`

***

### payment()

> **payment**(`params`): `this`

Defined in: transactions/pipeline.ts:78

#### Parameters

##### params

`Payment`

#### Returns

`this`

***

### setOptions()

> **setOptions**(`params`): `this`

Defined in: transactions/pipeline.ts:108

#### Parameters

##### params

`SetOptionsOpts`\<`SignerOpts`\>

#### Returns

`this`

***

### trustline()

> **trustline**(`params`): `this`

Defined in: transactions/pipeline.ts:97

#### Parameters

##### params

`Trustline`

#### Returns

`this`
