[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / buildBatchPayment

# Function: buildBatchPayment()

> **buildBatchPayment**(`params`): `Transaction`

Defined in: [transactions/helpers.ts:253](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L253)

Builds an unsigned Stellar transaction with one payment per destination.

## Parameters

### params

[`BuildBatchPaymentParams`](../interfaces/BuildBatchPaymentParams.md)

Batch payment parameters.

## Returns

`Transaction`

An unsigned Stellar transaction with multiple payment operations.

## Throws

A mapped Stellar error when the transaction cannot be built.

## Example

```ts
import { buildBatchPayment } from 'astral-loom-kit';

const tx = buildBatchPayment({
  source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  sourceSequence: '100',
  assetCode: 'XLM',
  destinations: [
    { destination: 'GDJTCF62UUYSAFAVIXHPRBR4AUZV6NYJR75INVDXLLRZLZQ62S44443R', amount: '5' },
  ],
  network: 'testnet',
});
console.log(tx.operations.length);
```
