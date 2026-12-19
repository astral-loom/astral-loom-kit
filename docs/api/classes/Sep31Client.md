[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep31Client

# Class: Sep31Client

Defined in: sep/sep31.ts:80

Client for SEP-0031 cross-border direct payments.
Discovers DIRECT_PAYMENT_SERVER from stellar.toml or accepts an HTTPS base URL.

## Constructors

### Constructor

> **new Sep31Client**(`config`): `Sep31Client`

Defined in: sep/sep31.ts:84

#### Parameters

##### config

[`AnchorClientInit`](../type-aliases/AnchorClientInit.md)

#### Returns

`Sep31Client`

## Methods

### createTransaction()

> **createTransaction**(`params`, `jwt`): `Promise`\<[`Sep31Transaction`](../interfaces/Sep31Transaction.md)\>

Defined in: sep/sep31.ts:111

#### Parameters

##### params

[`Sep31CreateTransactionParams`](../interfaces/Sep31CreateTransactionParams.md)

##### jwt

`string`

#### Returns

`Promise`\<[`Sep31Transaction`](../interfaces/Sep31Transaction.md)\>

***

### getInfo()

> **getInfo**(): `Promise`\<[`Sep31InfoResponse`](../interfaces/Sep31InfoResponse.md)\>

Defined in: sep/sep31.ts:102

#### Returns

`Promise`\<[`Sep31InfoResponse`](../interfaces/Sep31InfoResponse.md)\>

***

### getTransaction()

> **getTransaction**(`id`, `jwt`): `Promise`\<[`Sep31Transaction`](../interfaces/Sep31Transaction.md)\>

Defined in: sep/sep31.ts:142

#### Parameters

##### id

`string`

##### jwt

`string`

#### Returns

`Promise`\<[`Sep31Transaction`](../interfaces/Sep31Transaction.md)\>

***

### updateTransaction()

> **updateTransaction**(`id`, `fields`, `jwt`): `Promise`\<[`Sep31Transaction`](../interfaces/Sep31Transaction.md)\>

Defined in: sep/sep31.ts:154

#### Parameters

##### id

`string`

##### fields

[`Sep31UpdateTransactionFields`](../interfaces/Sep31UpdateTransactionFields.md)

##### jwt

`string`

#### Returns

`Promise`\<[`Sep31Transaction`](../interfaces/Sep31Transaction.md)\>

***

### fromDomain()

> `static` **fromDomain**(`domain`, `options?`): `Promise`\<`Sep31Client`\>

Defined in: sep/sep31.ts:89

#### Parameters

##### domain

`string`

##### options?

`Omit`\<[`AnchorClientOptions`](../interfaces/AnchorClientOptions.md), `"baseUrl"` \| `"domain"`\>

#### Returns

`Promise`\<`Sep31Client`\>
