[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / WatchableWalletAdapter

# Interface: WatchableWalletAdapter

Defined in: wallets/watcher.ts:16

Optional wallet capabilities used by the watcher. Adapters may implement
native change events or a network query; the watcher falls back to polling.

## Extends

- [`WalletAdapter`](WalletAdapter.md)

## Properties

### onAccountChange?

> `optional` **onAccountChange?**: `ListenerRegistrar`\<`string` \| `null`\>

Defined in: wallets/watcher.ts:18

***

### onDisconnect?

> `optional` **onDisconnect?**: `ListenerRegistrar`\<`void`\>

Defined in: wallets/watcher.ts:20

***

### onNetworkChange?

> `optional` **onNetworkChange?**: `ListenerRegistrar`\<`string`\>

Defined in: wallets/watcher.ts:19

## Methods

### connect()

> **connect**(): `Promise`\<`string`\>

Defined in: wallets/adapters.ts:12

Connects to the wallet and returns the public key

#### Returns

`Promise`\<`string`\>

#### Inherited from

[`WalletAdapter`](WalletAdapter.md).[`connect`](WalletAdapter.md#connect)

***

### disconnect()?

> `optional` **disconnect**(): `void` \| `Promise`\<`void`\>

Defined in: wallets/adapters.ts:20

Optional hook to clear local adapter session state

#### Returns

`void` \| `Promise`\<`void`\>

#### Inherited from

[`WalletAdapter`](WalletAdapter.md).[`disconnect`](WalletAdapter.md#disconnect)

***

### getNetwork()?

> `optional` **getNetwork**(): `string` \| `Promise`\<`string` \| `null`\> \| `null`

Defined in: wallets/watcher.ts:17

#### Returns

`string` \| `Promise`\<`string` \| `null`\> \| `null`

***

### getPublicKey()

> **getPublicKey**(): `Promise`\<`string` \| `null`\>

Defined in: wallets/adapters.ts:14

Gets the public key if already connected

#### Returns

`Promise`\<`string` \| `null`\>

#### Inherited from

[`WalletAdapter`](WalletAdapter.md).[`getPublicKey`](WalletAdapter.md#getpublickey)

***

### isConnected()

> **isConnected**(): `Promise`\<`boolean`\>

Defined in: wallets/adapters.ts:18

Checks if the wallet is available/connected

#### Returns

`Promise`\<`boolean`\>

#### Inherited from

[`WalletAdapter`](WalletAdapter.md).[`isConnected`](WalletAdapter.md#isconnected)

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

#### Inherited from

[`WalletAdapter`](WalletAdapter.md).[`signTransaction`](WalletAdapter.md#signtransaction)
