[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / BatchPaymentDestination

# Interface: BatchPaymentDestination

Defined in: [transactions/helpers.ts:190](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L190)

A destination and amount pair used in a batch payment.

## Example

```ts
import type { BatchPaymentDestination } from 'astral-loom-kit';

const destination: BatchPaymentDestination = {
  destination: 'GDJTCF62UUYSAFAVIXHPRBR4AUZV6NYJR75INVDXLLRZLZQ62S44443R',
  amount: '5',
};
```

## Properties

### amount

> **amount**: `string`

Defined in: [transactions/helpers.ts:194](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L194)

Amount to send to this destination as a decimal string.

***

### destination

> **destination**: `string`

Defined in: [transactions/helpers.ts:192](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L192)

Destination account public key (G...).
