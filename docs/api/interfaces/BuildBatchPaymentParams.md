[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / BuildBatchPaymentParams

# Interface: BuildBatchPaymentParams

Defined in: [transactions/helpers.ts:213](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L213)

Parameters for building a batch payment transaction.

## Example

```ts
import type { BuildBatchPaymentParams } from 'astral-loom-kit';

const params: BuildBatchPaymentParams = {
  source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  sourceSequence: '100',
  assetCode: 'XLM',
  destinations: [{ destination: 'GDJTCF62UUYSAFAVIXHPRBR4AUZV6NYJR75INVDXLLRZLZQ62S44443R', amount: '5' }],
  network: 'testnet',
};
```

## Properties

### assetCode

> **assetCode**: `string`

Defined in: [transactions/helpers.ts:219](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L219)

Asset code, for example `XLM` or `USDC`.

***

### assetIssuer?

> `optional` **assetIssuer?**: `string`

Defined in: [transactions/helpers.ts:221](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L221)

Asset issuer public key. Omit for native XLM.

***

### destinations

> **destinations**: [`BatchPaymentDestination`](BatchPaymentDestination.md)[]

Defined in: [transactions/helpers.ts:223](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L223)

Destinations and amounts to include in the transaction.

***

### fee?

> `optional` **fee?**: `string`

Defined in: [transactions/helpers.ts:227](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L227)

Optional transaction fee in stroops. Defaults to the network base fee.

***

### network

> **network**: [`NetworkName`](../type-aliases/NetworkName.md)

Defined in: [transactions/helpers.ts:225](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L225)

Target Stellar network name.

***

### source

> **source**: `string`

Defined in: [transactions/helpers.ts:215](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L215)

Source account public key (G...).

***

### sourceSequence

> **sourceSequence**: `string`

Defined in: [transactions/helpers.ts:217](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L217)

Current sequence number of the source account as a string.
