[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep12Client

# Class: Sep12Client

Defined in: sep/sep12.ts:47

Instantiate with the anchor home domain, e.g. new Sep12Client('anchor.example').

## Constructors

### Constructor

> **new Sep12Client**(`domain`, `fetchFn?`): `Sep12Client`

Defined in: sep/sep12.ts:48

#### Parameters

##### domain

`string`

##### fetchFn?

\{(`input`, `init?`): `Promise`\<`Response`\>; (`input`, `init?`): `Promise`\<`Response`\>; \}

#### Returns

`Sep12Client`

## Methods

### deleteCustomer()

> **deleteCustomer**(`account`, `jwt`): `Promise`\<`void`\>

Defined in: sep/sep12.ts:108

#### Parameters

##### account

`string`

##### jwt

`string`

#### Returns

`Promise`\<`void`\>

***

### getCustomer()

> **getCustomer**(`params`, `jwt`): `Promise`\<[`Customer`](../interfaces/Customer.md)\>

Defined in: sep/sep12.ts:93

#### Parameters

##### params

`Params`

##### jwt

`string`

#### Returns

`Promise`\<[`Customer`](../interfaces/Customer.md)\>

***

### putCustomer()

> **putCustomer**(`fields`, `jwt`): `Promise`\<\{ `id`: `string`; \}\>

Defined in: sep/sep12.ts:96

#### Parameters

##### fields

`Fields`

##### jwt

`string`

#### Returns

`Promise`\<\{ `id`: `string`; \}\>

***

### putCustomerVerification()

> **putCustomerVerification**(`params`, `jwt`): `Promise`\<[`Customer`](../interfaces/Customer.md)\>

Defined in: sep/sep12.ts:113

#### Parameters

##### params

`Params`

##### jwt

`string`

#### Returns

`Promise`\<[`Customer`](../interfaces/Customer.md)\>
