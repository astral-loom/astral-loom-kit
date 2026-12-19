[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / AlbedoAdapter

# Class: AlbedoAdapter

Defined in: [wallets/albedo.ts:19](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/wallets/albedo.ts#L19)

Wallet adapter for the Albedo web wallet.

## Example

```ts
import { AlbedoAdapter } from 'astral-loom-kit';

const wallet = new AlbedoAdapter();
const publicKey = await wallet.connect();
console.log(publicKey);
```

## Implements

- [`WalletAdapter`](../interfaces/WalletAdapter.md)

## Constructors

### Constructor

> **new AlbedoAdapter**(): `AlbedoAdapter`

#### Returns

`AlbedoAdapter`

## Methods

### connect()

> **connect**(): `Promise`\<`string`\>

Defined in: [wallets/albedo.ts:42](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/wallets/albedo.ts#L42)

Connect to Albedo and request the active public key.

#### Returns

`Promise`\<`string`\>

The connected account public key.

#### Throws

A mapped error when the Albedo prompt fails.

#### Example

```ts
import { AlbedoAdapter } from 'astral-loom-kit';

const wallet = new AlbedoAdapter();
const publicKey = await wallet.connect();
```

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`connect`](../interfaces/WalletAdapter.md#connect)

***

### getPublicKey()

> **getPublicKey**(): `Promise`\<`string` \| `null`\>

Defined in: [wallets/albedo.ts:68](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/wallets/albedo.ts#L68)

Read the public key without a prompt.

Albedo does not provide a silent current-key lookup, so this always
returns `null`. Call `connect` instead.

#### Returns

`Promise`\<`string` \| `null`\>

Always `null` for Albedo.

#### Example

```ts
import { AlbedoAdapter } from 'astral-loom-kit';

const wallet = new AlbedoAdapter();
console.log(await wallet.getPublicKey()); // null
```

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`getPublicKey`](../interfaces/WalletAdapter.md#getpublickey)

***

### isConnected()

> **isConnected**(): `Promise`\<`boolean`\>

Defined in: [wallets/albedo.ts:118](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/wallets/albedo.ts#L118)

Check whether Albedo is available.

Albedo is a web wallet, so it is always available in a browser context.

#### Returns

`Promise`\<`boolean`\>

Always `true`.

#### Example

```ts
import { AlbedoAdapter } from 'astral-loom-kit';

const wallet = new AlbedoAdapter();
console.log(await wallet.isConnected()); // true
```

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`isConnected`](../interfaces/WalletAdapter.md#isconnected)

***

### signTransaction()

> **signTransaction**(`transaction`, `network`): `Promise`\<`string`\>

Defined in: [wallets/albedo.ts:89](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/wallets/albedo.ts#L89)

Ask Albedo to sign a transaction.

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

#### Throws

A mapped error when signing fails.

#### Example

```ts
import { AlbedoAdapter } from 'astral-loom-kit';

const wallet = new AlbedoAdapter();
const signedXdr = await wallet.signTransaction(transaction, 'testnet');
```

#### Implementation of

[`WalletAdapter`](../interfaces/WalletAdapter.md).[`signTransaction`](../interfaces/WalletAdapter.md#signtransaction)
