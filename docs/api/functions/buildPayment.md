[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / buildPayment

# Function: buildPayment()

> **buildPayment**(`params`): `Transaction`

Defined in: [transactions/helpers.ts:63](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L63)

Builds an unsigned Stellar payment transaction.

## Parameters

### params

[`BuildPaymentParams`](../interfaces/BuildPaymentParams.md)

Payment parameters.

## Returns

`Transaction`

An unsigned Stellar transaction with one payment operation.

## Throws

A mapped Stellar error when the transaction cannot be built.

## Example

```ts
import { buildPayment } from 'astral-loom-kit';

const tx = buildPayment({
  source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  sourceSequence: '100',
  destination: 'GDJTCF62UUYSAFAVIXHPRBR4AUZV6NYJR75INVDXLLRZLZQ62S44443R',
  assetCode: 'XLM',
  amount: '10',
  network: 'testnet',
});
console.log(tx.operations[0].type);
```
