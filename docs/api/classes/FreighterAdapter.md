[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / FreighterAdapter

# Class: FreighterAdapter

Defined in: wallets/adapters.ts:46

Interface for Wallet Adapters.
Implement this interface to add support for new wallets (e.g., Freighter, Albedo, xBull).

## Implements

- [`WalletAdapter`](../interfaces/WalletAdapter.md)

## Constructors

### Constructor

> **new FreighterAdapter**(`options?`): `FreighterAdapter`

Defined in: wallets/adapters.ts:49

#### Parameters

##### options?

[`WalletAdapterOptions`](../interfaces/WalletAdapterOptions.md) = `{}`

#### Returns

`FreighterAdapter`

## Methods

### connect()

> **connect**(): `Promise`\<`string`\>

Defined in: wallets/adapters.ts:59

Connects to the wallet and returns the public key

#### Returns

`Promise`\<`string`\>

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`connect`](../interfaces/WalletAdapter.md#connect)

***

### getPublicKey()

> **getPublicKey**(): `Promise`\<`string` \| `null`\>

Defined in: wallets/adapters.ts:79

Gets the public key if already connected

#### Returns

`Promise`\<`string` \| `null`\>

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`getPublicKey`](../interfaces/WalletAdapter.md#getpublickey)

***

### isConnected()

> **isConnected**(): `Promise`\<`boolean`\>

Defined in: wallets/adapters.ts:110

Checks if the wallet is available/connected

#### Returns

`Promise`\<`boolean`\>

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`isConnected`](../interfaces/WalletAdapter.md#isconnected)

***

### signTransaction()

> **signTransaction**(`transaction`, `network`): `Promise`\<`string`\>

Defined in: wallets/adapters.ts:92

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
