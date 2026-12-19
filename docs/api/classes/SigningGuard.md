[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / SigningGuard

# Class: SigningGuard

Defined in: wallets/signing-guard.ts:15

Serializes wallet signing requests and enforces a timeout so a hung wallet
prompt cannot block the app forever or overlap with another signing request.

## Constructors

### Constructor

> **new SigningGuard**(`options?`): `SigningGuard`

Defined in: wallets/signing-guard.ts:19

#### Parameters

##### options?

[`WalletAdapterOptions`](../interfaces/WalletAdapterOptions.md) = `{}`

#### Returns

`SigningGuard`

## Accessors

### isSigning

#### Get Signature

> **get** **isSigning**(): `boolean`

Defined in: wallets/signing-guard.ts:27

##### Returns

`boolean`

## Methods

### run()

> **run**\<`T`\>(`operation`): `Promise`\<`T`\>

Defined in: wallets/signing-guard.ts:31

#### Type Parameters

##### T

`T`

#### Parameters

##### operation

() => `Promise`\<`T`\>

#### Returns

`Promise`\<`T`\>
