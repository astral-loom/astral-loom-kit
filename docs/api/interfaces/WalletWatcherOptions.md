[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / WalletWatcherOptions

# Interface: WalletWatcherOptions

Defined in: wallets/watcher.ts:23

## Properties

### intervalMs?

> `optional` **intervalMs?**: `number`

Defined in: wallets/watcher.ts:25

Polling interval in milliseconds. Defaults to 15000ms.

***

### onAccountChange?

> `optional` **onAccountChange?**: (`publicKey`) => `void`

Defined in: wallets/watcher.ts:26

#### Parameters

##### publicKey

`string` \| `null`

#### Returns

`void`

***

### onDisconnect?

> `optional` **onDisconnect?**: () => `void`

Defined in: wallets/watcher.ts:28

#### Returns

`void`

***

### onNetworkChange?

> `optional` **onNetworkChange?**: (`network`) => `void`

Defined in: wallets/watcher.ts:27

#### Parameters

##### network

`string`

#### Returns

`void`
