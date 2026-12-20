[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / XBullAdapter

# Class: XBullAdapter

Defined in: wallets/xbull.ts:23

Wallet adapter for the xBull browser extension (`window.xBullSDK`).

## Implements

- [`WalletAdapter`](../interfaces/WalletAdapter.md)

## Constructors

### Constructor

> **new XBullAdapter**(`options?`): `XBullAdapter`

Defined in: wallets/xbull.ts:27

#### Parameters

##### options?

[`WalletAdapterOptions`](../interfaces/WalletAdapterOptions.md) = `{}`

#### Returns

`XBullAdapter`

## Methods

### connect()

> **connect**(): `Promise`\<`string`\>

Defined in: wallets/xbull.ts:38

Connects to the wallet and returns the public key

#### Returns

`Promise`\<`string`\>

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`connect`](../interfaces/WalletAdapter.md#connect)

***

### disconnect()

> **disconnect**(): `void`

Defined in: wallets/xbull.ts:97

Optional hook to clear local adapter session state

#### Returns

`void`

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`disconnect`](../interfaces/WalletAdapter.md#disconnect)

***

### getPublicKey()

> **getPublicKey**(): `Promise`\<`string` \| `null`\>

Defined in: wallets/xbull.ts:62

Gets the public key if already connected

#### Returns

`Promise`\<`string` \| `null`\>

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`getPublicKey`](../interfaces/WalletAdapter.md#getpublickey)

***

### isConnected()

> **isConnected**(): `Promise`\<`boolean`\>

Defined in: wallets/xbull.ts:93

Checks if the wallet is available/connected

#### Returns

`Promise`\<`boolean`\>

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`isConnected`](../interfaces/WalletAdapter.md#isconnected)

***

### signTransaction()

> **signTransaction**(`transaction`, `network`): `Promise`\<`string`\>

Defined in: wallets/xbull.ts:75

Signs a transaction

#### Parameters

##### transaction

`Transaction`

##### network

[`CustomNetworkName`](../type-aliases/CustomNetworkName.md)

#### Returns

`Promise`\<`string`\>

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`signTransaction`](../interfaces/WalletAdapter.md#signtransaction)
