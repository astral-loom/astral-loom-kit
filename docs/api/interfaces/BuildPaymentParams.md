[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / BuildPaymentParams

# Interface: BuildPaymentParams

Defined in: [transactions/helpers.ts:22](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L22)

Parameters for building a single Stellar payment transaction.

## Example

```ts
import type { BuildPaymentParams } from 'astral-loom-kit';

const params: BuildPaymentParams = {
  source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  sourceSequence: '100',
  destination: 'GDJTCF62UUYSAFAVIXHPRBR4AUZV6NYJR75INVDXLLRZLZQ62S44443R',
  assetCode: 'XLM',
  amount: '10',
  network: 'testnet',
};
```

## Properties

### amount

> **amount**: `string`

Defined in: [transactions/helpers.ts:34](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L34)

Amount to send as a decimal string.

***

### assetCode

> **assetCode**: `string`

Defined in: [transactions/helpers.ts:30](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L30)

Asset code, for example `XLM` or `USDC`.

***

### assetIssuer?

> `optional` **assetIssuer?**: `string`

Defined in: [transactions/helpers.ts:32](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L32)

Asset issuer public key. Omit for native XLM.

***

### destination

> **destination**: `string`

Defined in: [transactions/helpers.ts:28](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L28)

Destination account public key (G...).

***

### fee?

> `optional` **fee?**: `string`

Defined in: [transactions/helpers.ts:38](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L38)

Optional transaction fee in stroops. Defaults to the network base fee.

***

### network

> **network**: [`NetworkName`](../type-aliases/NetworkName.md)

Defined in: [transactions/helpers.ts:36](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L36)

Target Stellar network name.

***

### source

> **source**: `string`

Defined in: [transactions/helpers.ts:24](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L24)

Source account public key (G...).

***

### sourceSequence

> **sourceSequence**: `string`

Defined in: [transactions/helpers.ts:26](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L26)

Current sequence number of the source account as a string.
