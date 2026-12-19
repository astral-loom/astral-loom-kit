[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / BuildTrustlineParams

# Interface: BuildTrustlineParams

Defined in: [transactions/helpers.ts:112](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L112)

Parameters for building a Stellar trustline transaction.

## Example

```ts
import type { BuildTrustlineParams } from 'astral-loom-kit';

const params: BuildTrustlineParams = {
  source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  sourceSequence: '100',
  assetCode: 'USDC',
  assetIssuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  network: 'testnet',
};
```

## Properties

### assetCode

> **assetCode**: `string`

Defined in: [transactions/helpers.ts:118](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L118)

Asset code for the trustline.

***

### assetIssuer

> **assetIssuer**: `string`

Defined in: [transactions/helpers.ts:120](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L120)

Asset issuer public key.

***

### fee?

> `optional` **fee?**: `string`

Defined in: [transactions/helpers.ts:126](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L126)

Optional transaction fee in stroops. Defaults to the network base fee.

***

### limit?

> `optional` **limit?**: `string`

Defined in: [transactions/helpers.ts:122](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L122)

Optional trustline limit as a decimal string.

***

### network

> **network**: [`NetworkName`](../type-aliases/NetworkName.md)

Defined in: [transactions/helpers.ts:124](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L124)

Target Stellar network name.

***

### source

> **source**: `string`

Defined in: [transactions/helpers.ts:114](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L114)

Source account public key (G...).

***

### sourceSequence

> **sourceSequence**: `string`

Defined in: [transactions/helpers.ts:116](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L116)

Current sequence number of the source account as a string.
