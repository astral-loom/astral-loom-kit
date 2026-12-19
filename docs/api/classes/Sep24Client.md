[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep24Client

# Class: Sep24Client

Defined in: sep/sep24.ts:180

Client for SEP-0024 interactive hosted deposits and withdrawals.
REST methods do not touch browser globals and work in SSR or Node.

## Constructors

### Constructor

> **new Sep24Client**(`config`): `Sep24Client`

Defined in: sep/sep24.ts:184

#### Parameters

##### config

[`AnchorClientInit`](../type-aliases/AnchorClientInit.md)

#### Returns

`Sep24Client`

## Methods

### getInfo()

> **getInfo**(): `Promise`\<[`Sep24InfoResponse`](../interfaces/Sep24InfoResponse.md)\>

Defined in: sep/sep24.ts:206

#### Returns

`Promise`\<[`Sep24InfoResponse`](../interfaces/Sep24InfoResponse.md)\>

***

### getTransaction()

> **getTransaction**(`id`, `jwt`): `Promise`\<[`Sep24Transaction`](../interfaces/Sep24Transaction.md)\>

Defined in: sep/sep24.ts:246

#### Parameters

##### id

`string`

##### jwt

`string`

#### Returns

`Promise`\<[`Sep24Transaction`](../interfaces/Sep24Transaction.md)\>

***

### pollUntilTerminal()

> **pollUntilTerminal**(`id`, `jwt`, `options?`): `Promise`\<[`Sep24Transaction`](../interfaces/Sep24Transaction.md)\>

Defined in: sep/sep24.ts:260

#### Parameters

##### id

`string`

##### jwt

`string`

##### options?

[`Sep24PollOptions`](../interfaces/Sep24PollOptions.md) = `{}`

#### Returns

`Promise`\<[`Sep24Transaction`](../interfaces/Sep24Transaction.md)\>

***

### startDeposit()

> **startDeposit**(`params`, `jwt`): `Promise`\<[`Sep24InteractiveResponse`](../interfaces/Sep24InteractiveResponse.md)\>

Defined in: sep/sep24.ts:215

#### Parameters

##### params

[`Sep24InteractiveParams`](../interfaces/Sep24InteractiveParams.md)

##### jwt

`string`

#### Returns

`Promise`\<[`Sep24InteractiveResponse`](../interfaces/Sep24InteractiveResponse.md)\>

***

### startWithdraw()

> **startWithdraw**(`params`, `jwt`): `Promise`\<[`Sep24InteractiveResponse`](../interfaces/Sep24InteractiveResponse.md)\>

Defined in: sep/sep24.ts:222

#### Parameters

##### params

[`Sep24InteractiveParams`](../interfaces/Sep24InteractiveParams.md)

##### jwt

`string`

#### Returns

`Promise`\<[`Sep24InteractiveResponse`](../interfaces/Sep24InteractiveResponse.md)\>

***

### fromDomain()

> `static` **fromDomain**(`domain`, `options?`): `Promise`\<`Sep24Client`\>

Defined in: sep/sep24.ts:193

#### Parameters

##### domain

`string`

##### options?

`Omit`\<[`AnchorClientOptions`](../interfaces/AnchorClientOptions.md), `"baseUrl"` \| `"domain"`\>

#### Returns

`Promise`\<`Sep24Client`\>
