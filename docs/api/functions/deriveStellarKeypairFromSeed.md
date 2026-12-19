[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / deriveStellarKeypairFromSeed

# Function: deriveStellarKeypairFromSeed()

> **deriveStellarKeypairFromSeed**(`seedBytes`, `accountIndex`): `Promise`\<`Keypair`\>

Defined in: accounts/hd.ts:154

Derive a Stellar keypair from a raw BIP-39 seed using the hardened
SLIP-0010 Ed25519 path for a Stellar account (`m/44'/148'/{accountIndex}'`).

This function uses the Web Crypto API, so it works in Node.js and modern
browsers without Node-only crypto polyfills. It returns a promise because
Web Crypto HMAC operations are asynchronous.

## Parameters

### seedBytes

`Uint8Array`

Raw BIP-39 seed bytes. Must be a `Uint8Array` between 16 and 64 bytes long.

### accountIndex

`number`

Non-negative integer Stellar account index (0 to 2147483647).

## Returns

`Promise`\<`Keypair`\>

A promise that resolves to the derived Stellar `Keypair`.

## Throws

When the seed or account index is invalid, or when key derivation fails.

## Example

```ts
import { deriveStellarKeypairFromSeed } from 'astral-loom-kit';

const seed = Uint8Array.from({ length: 64 }, (_, i) => i);
const keypair = await deriveStellarKeypairFromSeed(seed, 0);
console.log(keypair.publicKey());
```
