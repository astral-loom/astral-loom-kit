[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / XBullSDK

# Interface: XBullSDK

Defined in: wallets/xbull.ts:7

## Methods

### connect()

> **connect**(`permissions`): `Promise`\<`string` \| `void`\>

Defined in: wallets/xbull.ts:8

#### Parameters

##### permissions

###### canRequestPublicKey?

`boolean`

###### canRequestSign?

`boolean`

#### Returns

`Promise`\<`string` \| `void`\>

***

### getPublicKey()

> **getPublicKey**(): `Promise`\<`string`\>

Defined in: wallets/xbull.ts:12

#### Returns

`Promise`\<`string`\>

***

### signXDR()

> **signXDR**(`xdr`, `options?`): `Promise`\<`string`\>

Defined in: wallets/xbull.ts:13

#### Parameters

##### xdr

`string`

##### options?

###### network?

`string`

###### publicKey?

`string`

#### Returns

`Promise`\<`string`\>
