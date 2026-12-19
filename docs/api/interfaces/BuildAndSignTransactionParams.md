[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / BuildAndSignTransactionParams

# Interface: BuildAndSignTransactionParams

Defined in: transactions/helpers.ts:425

## Properties

### adapter

> **adapter**: [`WalletAdapter`](WalletAdapter.md)

Defined in: transactions/helpers.ts:429

Wallet adapter used to sign the built transaction.

***

### build

> **build**: () => `Transaction` \| `Promise`\<`Transaction`\>

Defined in: transactions/helpers.ts:427

Builder callback returning an unsigned Stellar Transaction.

#### Returns

`Transaction` \| `Promise`\<`Transaction`\>

***

### hooks?

> `optional` **hooks?**: [`StellarKitHooks`](StellarKitHooks.md)

Defined in: transactions/helpers.ts:433

Optional observability lifecycle hooks.

***

### network

> **network**: [`CustomNetworkName`](../type-aliases/CustomNetworkName.md)

Defined in: transactions/helpers.ts:431

Target Stellar network for signing.
