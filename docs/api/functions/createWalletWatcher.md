[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / createWalletWatcher

# Function: createWalletWatcher()

> **createWalletWatcher**(`adapter`, `options?`): [`WalletWatcher`](../interfaces/WalletWatcher.md)

Defined in: wallets/watcher.ts:64

Watches a wallet adapter for account, network, and disconnect changes.
Uses native adapter events when available, otherwise falls back to a
visibility-aware polling timer. `stop()` releases all timers and listeners.

## Parameters

### adapter

[`WalletAdapter`](../interfaces/WalletAdapter.md)

### options?

[`WalletWatcherOptions`](../interfaces/WalletWatcherOptions.md) = `{}`

## Returns

[`WalletWatcher`](../interfaces/WalletWatcher.md)
