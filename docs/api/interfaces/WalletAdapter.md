[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / WalletAdapter

# Interface: WalletAdapter

Defined in: [wallets/adapters.ts:21](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/wallets/adapters.ts#L21)

Interface for Wallet Adapters.
Implement this interface to add support for new wallets (e.g., Albedo, xBull).

## Example

```ts
import type { WalletAdapter } from 'astral-loom-kit';

const wallet: WalletAdapter = new MyWalletAdapter();
const publicKey = await wallet.connect();
```

## Methods

### connect()

> **connect**(): `Promise`\<`string`\>

Defined in: [wallets/adapters.ts:27](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/wallets/adapters.ts#L27)

Connects to the wallet and returns the public key.

#### Returns

`Promise`\<`string`\>

The connected account public key.

***

### getPublicKey()

> **getPublicKey**(): `Promise`\<`string` \| `null`\>

Defined in: [wallets/adapters.ts:29](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/wallets/adapters.ts#L29)

Gets the public key if already connected.

#### Returns

`Promise`\<`string` \| `null`\>

***

### isConnected()

> **isConnected**(): `Promise`\<`boolean`\>

Defined in: [wallets/adapters.ts:39](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/wallets/adapters.ts#L39)

Checks if the wallet is connected.

#### Returns

`Promise`\<`boolean`\>

***

### signTransaction()

> **signTransaction**(`transaction`, `network`): `Promise`\<`string`\>

Defined in: [wallets/adapters.ts:37](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/wallets/adapters.ts#L37)

Signs a transaction.

#### Parameters

##### transaction

`Transaction`

Transaction to sign.

##### network

[`NetworkName`](../type-aliases/NetworkName.md)

Network used for the signature.

#### Returns

`Promise`\<`string`\>

The signed transaction XDR.
