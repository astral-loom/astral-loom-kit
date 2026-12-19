[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / WalletAdapter

# Interface: WalletAdapter

Defined in: wallets/adapters.ts:10

Interface for Wallet Adapters.
Implement this interface to add support for new wallets (e.g., Freighter, Albedo, xBull).

## Extended by

- [`WatchableWalletAdapter`](WatchableWalletAdapter.md)

## Methods

### connect()

> **connect**(): `Promise`\<`string`\>

Defined in: wallets/adapters.ts:12

Connects to the wallet and returns the public key

#### Returns

`Promise`\<`string`\>

***

### disconnect()?

> `optional` **disconnect**(): `void` \| `Promise`\<`void`\>

Defined in: wallets/adapters.ts:20

Optional hook to clear local adapter session state

#### Returns

`void` \| `Promise`\<`void`\>

***

### getPublicKey()

> **getPublicKey**(): `Promise`\<`string` \| `null`\>

Defined in: wallets/adapters.ts:14

Gets the public key if already connected

#### Returns

`Promise`\<`string` \| `null`\>

***

### isConnected()

> **isConnected**(): `Promise`\<`boolean`\>

Defined in: wallets/adapters.ts:18

Checks if the wallet is available/connected

#### Returns

`Promise`\<`boolean`\>

***

### signTransaction()

> **signTransaction**(`transaction`, `network`): `Promise`\<`string`\>

Defined in: wallets/adapters.ts:16

Signs a transaction

#### Parameters

##### transaction

`Transaction`

##### network

[`CustomNetworkName`](../type-aliases/CustomNetworkName.md)

#### Returns

`Promise`\<`string`\>
