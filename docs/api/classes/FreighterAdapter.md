[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / FreighterAdapter

# Class: FreighterAdapter

Defined in: [wallets/adapters.ts:54](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/wallets/adapters.ts#L54)

Wallet adapter for the Freighter browser wallet.

## Example

```ts
import { FreighterAdapter } from 'astral-loom-kit';

const wallet = new FreighterAdapter();
const publicKey = await wallet.connect();
console.log(publicKey);
```

## Implements

- [`WalletAdapter`](../interfaces/WalletAdapter.md)

## Constructors

### Constructor

> **new FreighterAdapter**(): `FreighterAdapter`

#### Returns

`FreighterAdapter`

## Methods

### connect()

> **connect**(): `Promise`\<`string`\>

Defined in: [wallets/adapters.ts:69](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/wallets/adapters.ts#L69)

Connect to Freighter and return the active public key.

#### Returns

`Promise`\<`string`\>

The connected account public key.

#### Throws

A mapped error when Freighter is unavailable or rejects access.

#### Example

```ts
import { FreighterAdapter } from 'astral-loom-kit';

const wallet = new FreighterAdapter();
const publicKey = await wallet.connect();
```

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`connect`](../interfaces/WalletAdapter.md#connect)

***

### getPublicKey()

> **getPublicKey**(): `Promise`\<`string` \| `null`\>

Defined in: [wallets/adapters.ts:96](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/wallets/adapters.ts#L96)

Read the public key if Freighter is already connected.

#### Returns

`Promise`\<`string` \| `null`\>

The public key, or `null` when Freighter is unavailable or locked.

#### Example

```ts
import { FreighterAdapter } from 'astral-loom-kit';

const wallet = new FreighterAdapter();
const publicKey = await wallet.getPublicKey();
```

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`getPublicKey`](../interfaces/WalletAdapter.md#getpublickey)

***

### isConnected()

> **isConnected**(): `Promise`\<`boolean`\>

Defined in: [wallets/adapters.ts:150](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/wallets/adapters.ts#L150)

Check whether Freighter is installed and available.

#### Returns

`Promise`\<`boolean`\>

`true` when Freighter reports a connection.

#### Example

```ts
import { FreighterAdapter } from 'astral-loom-kit';

const wallet = new FreighterAdapter();
console.log(await wallet.isConnected());
```

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`isConnected`](../interfaces/WalletAdapter.md#isconnected)

***

### signTransaction()

> **signTransaction**(`transaction`, `network`): `Promise`\<`string`\>

Defined in: [wallets/adapters.ts:124](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/wallets/adapters.ts#L124)

Ask Freighter to sign a transaction.

#### Parameters

##### transaction

`Transaction`

Transaction to sign.

##### network

[`NetworkName`](../type-aliases/NetworkName.md)

Network passphrase to sign with.

#### Returns

`Promise`\<`string`\>

The signed transaction XDR.

#### Throws

A mapped error when signing fails.

#### Example

```ts
import { FreighterAdapter } from 'astral-loom-kit';

const wallet = new FreighterAdapter();
const signedXdr = await wallet.signTransaction(transaction, 'testnet');
```

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`signTransaction`](../interfaces/WalletAdapter.md#signtransaction)
