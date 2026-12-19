[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / BuildPathPaymentParams

# Interface: BuildPathPaymentParams

Defined in: [transactions/helpers.ts:304](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L304)

Parameters for building a strict-receive path payment transaction.

## Example

```ts
import type { BuildPathPaymentParams } from 'astral-loom-kit';

const params: BuildPathPaymentParams = {
  source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  sourceSequence: '100',
  sendAssetCode: 'XLM',
  sendMax: '10',
  destination: 'GDJTCF62UUYSAFAVIXHPRBR4AUZV6NYJR75INVDXLLRZLZQ62S44443R',
  destAssetCode: 'XLM',
  destAmount: '10',
  network: 'testnet',
};
```

## Properties

### destAmount

> **destAmount**: `string`

Defined in: [transactions/helpers.ts:322](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L322)

Exact amount of the destination asset to deliver.

***

### destAssetCode

> **destAssetCode**: `string`

Defined in: [transactions/helpers.ts:318](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L318)

Asset code to deliver to the destination.

***

### destAssetIssuer?

> `optional` **destAssetIssuer?**: `string`

Defined in: [transactions/helpers.ts:320](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L320)

Issuer of the delivered asset. Omit for native XLM.

***

### destination

> **destination**: `string`

Defined in: [transactions/helpers.ts:316](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L316)

Destination account public key (G...).

***

### fee?

> `optional` **fee?**: `string`

Defined in: [transactions/helpers.ts:328](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L328)

Optional transaction fee in stroops. Defaults to the network base fee.

***

### network

> **network**: [`NetworkName`](../type-aliases/NetworkName.md)

Defined in: [transactions/helpers.ts:326](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L326)

Target Stellar network name.

***

### path?

> `optional` **path?**: `Asset`[]

Defined in: [transactions/helpers.ts:324](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L324)

Optional intermediate assets for the conversion path.

***

### sendAssetCode

> **sendAssetCode**: `string`

Defined in: [transactions/helpers.ts:310](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L310)

Asset code sent by the source account.

***

### sendAssetIssuer?

> `optional` **sendAssetIssuer?**: `string`

Defined in: [transactions/helpers.ts:312](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L312)

Issuer of the sent asset. Omit for native XLM.

***

### sendMax

> **sendMax**: `string`

Defined in: [transactions/helpers.ts:314](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L314)

Maximum amount of the sent asset to spend.

***

### source

> **source**: `string`

Defined in: [transactions/helpers.ts:306](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L306)

Source account public key (G...).

***

### sourceSequence

> **sourceSequence**: `string`

Defined in: [transactions/helpers.ts:308](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L308)

Current sequence number of the source account as a string.
