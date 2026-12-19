[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep6Client

# Class: Sep6Client

Defined in: sep/sep6.ts:196

Client for SEP-0006 programmatic deposit and withdrawal flows.
Discovers TRANSFER_SERVER from stellar.toml or accepts an HTTPS base URL.

## Constructors

### Constructor

> **new Sep6Client**(`config`): `Sep6Client`

Defined in: sep/sep6.ts:200

#### Parameters

##### config

[`AnchorClientInit`](../type-aliases/AnchorClientInit.md)

#### Returns

`Sep6Client`

## Methods

### deposit()

> **deposit**(`params`, `jwt?`): `Promise`\<[`Sep6DepositResponse`](../interfaces/Sep6DepositResponse.md)\>

Defined in: sep/sep6.ts:256

#### Parameters

##### params

[`Sep6DepositParams`](../interfaces/Sep6DepositParams.md)

##### jwt?

`string`

#### Returns

`Promise`\<[`Sep6DepositResponse`](../interfaces/Sep6DepositResponse.md)\>

***

### getFee()

> **getFee**(`params`, `jwt?`): `Promise`\<[`Sep6FeeResponse`](../interfaces/Sep6FeeResponse.md)\>

Defined in: sep/sep6.ts:229

#### Parameters

##### params

[`Sep6FeeParams`](../interfaces/Sep6FeeParams.md)

##### jwt?

`string`

#### Returns

`Promise`\<[`Sep6FeeResponse`](../interfaces/Sep6FeeResponse.md)\>

***

### getInfo()

> **getInfo**(`jwt?`): `Promise`\<[`Sep6InfoResponse`](../interfaces/Sep6InfoResponse.md)\>

Defined in: sep/sep6.ts:218

#### Parameters

##### jwt?

`string`

#### Returns

`Promise`\<[`Sep6InfoResponse`](../interfaces/Sep6InfoResponse.md)\>

***

### getTransaction()

> **getTransaction**(`id`, `jwt?`): `Promise`\<[`Sep6Transaction`](../interfaces/Sep6Transaction.md)\>

Defined in: sep/sep6.ts:345

#### Parameters

##### id

`string`

##### jwt?

`string`

#### Returns

`Promise`\<[`Sep6Transaction`](../interfaces/Sep6Transaction.md)\>

***

### getTransactions()

> **getTransactions**(`params?`, `jwt?`): `Promise`\<[`Sep6Transaction`](../interfaces/Sep6Transaction.md)[]\>

Defined in: sep/sep6.ts:359

#### Parameters

##### params?

[`Sep6TransactionsParams`](../interfaces/Sep6TransactionsParams.md) = `{}`

##### jwt?

`string`

#### Returns

`Promise`\<[`Sep6Transaction`](../interfaces/Sep6Transaction.md)[]\>

***

### pollTransaction()

> **pollTransaction**(`id`, `options?`, `jwt?`): `Promise`\<[`Sep6Transaction`](../interfaces/Sep6Transaction.md)\>

Defined in: sep/sep6.ts:407

#### Parameters

##### id

`string`

##### options?

[`Sep6PollOptions`](../interfaces/Sep6PollOptions.md) = `{}`

##### jwt?

`string`

#### Returns

`Promise`\<[`Sep6Transaction`](../interfaces/Sep6Transaction.md)\>

***

### withdraw()

> **withdraw**(`params`, `jwt?`): `Promise`\<[`Sep6WithdrawResponse`](../interfaces/Sep6WithdrawResponse.md)\>

Defined in: sep/sep6.ts:299

#### Parameters

##### params

[`Sep6WithdrawParams`](../interfaces/Sep6WithdrawParams.md)

##### jwt?

`string`

#### Returns

`Promise`\<[`Sep6WithdrawResponse`](../interfaces/Sep6WithdrawResponse.md)\>

***

### fromDomain()

> `static` **fromDomain**(`domain`, `options?`): `Promise`\<`Sep6Client`\>

Defined in: sep/sep6.ts:205

#### Parameters

##### domain

`string`

##### options?

`Omit`\<[`AnchorClientOptions`](../interfaces/AnchorClientOptions.md), `"baseUrl"` \| `"domain"`\>

#### Returns

`Promise`\<`Sep6Client`\>
