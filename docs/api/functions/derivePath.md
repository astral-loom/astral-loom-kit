[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / derivePath

# Function: derivePath()

> **derivePath**(`seedBytes`, `path`): `Promise`\<`Keypair`\>

Defined in: accounts/hd.ts:189

Derive a Stellar keypair from a raw BIP-39 seed and a hardened derivation
path such as `m/44'/148'/0'`.

All path segments after `m` must be hardened (end with `'`). Non-hardened
segments, negative values and indices above 2147483647 are rejected with a
`StellarKitError`.

## Parameters

### seedBytes

`Uint8Array`

Raw BIP-39 seed bytes. Must be a `Uint8Array` between 16 and 64 bytes long.

### path

`string`

Hardened SLIP-0010 derivation path, for example `m/44'/148'/0'`.

## Returns

`Promise`\<`Keypair`\>

A promise that resolves to the derived Stellar `Keypair`.

## Throws

When the seed or path is invalid, or when key derivation fails.

## Example

```ts
import { derivePath } from 'astral-loom-kit';

const seed = new Uint8Array(64);
const keypair = await derivePath(seed, "m/44'/148'/0'");
console.log(keypair.secret());
```
