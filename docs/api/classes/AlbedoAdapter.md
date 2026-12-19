[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / AlbedoAdapter

# Class: AlbedoAdapter

Defined in: wallets/albedo.ts:15

Interface for Wallet Adapters.
Implement this interface to add support for new wallets (e.g., Freighter, Albedo, xBull).

## Implements

- [`WalletAdapter`](../interfaces/WalletAdapter.md)

## Constructors

### Constructor

> **new AlbedoAdapter**(`options?`): `AlbedoAdapter`

Defined in: wallets/albedo.ts:19

#### Parameters

##### options?

[`WalletAdapterOptions`](../interfaces/WalletAdapterOptions.md) = `{}`

#### Returns

`AlbedoAdapter`

## Methods

### connect()

> **connect**(): `Promise`\<`string`\>

Defined in: wallets/albedo.ts:31

Connects to the wallet and returns the public key

#### Returns

`Promise`\<`string`\>

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`connect`](../interfaces/WalletAdapter.md#connect)

***

### disconnect()

> **disconnect**(): `void`

Defined in: wallets/albedo.ts:67

Optional hook to clear local adapter session state

#### Returns

`void`

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`disconnect`](../interfaces/WalletAdapter.md#disconnect)

***

### getPublicKey()

> **getPublicKey**(): `Promise`\<`string` \| `null`\>

Defined in: wallets/albedo.ts:42

Gets the public key if already connected

#### Returns

`Promise`\<`string` \| `null`\>

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`getPublicKey`](../interfaces/WalletAdapter.md#getpublickey)

***

### isConnected()

> **isConnected**(): `Promise`\<`boolean`\>

Defined in: wallets/albedo.ts:63

Checks if the wallet is available/connected

#### Returns

`Promise`\<`boolean`\>

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`isConnected`](../interfaces/WalletAdapter.md#isconnected)

***

### signTransaction()

> **signTransaction**(`transaction`, `network`): `Promise`\<`string`\>

Defined in: wallets/albedo.ts:47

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
