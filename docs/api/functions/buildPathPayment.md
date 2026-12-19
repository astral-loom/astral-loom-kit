[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / buildPathPayment

# Function: buildPathPayment()

> **buildPathPayment**(`params`): `Transaction`

Defined in: [transactions/helpers.ts:355](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L355)

Builds an unsigned Stellar strict-receive path payment transaction.

## Parameters

### params

[`BuildPathPaymentParams`](../interfaces/BuildPathPaymentParams.md)

Path payment parameters.

## Returns

`Transaction`

An unsigned Stellar transaction with one pathPaymentStrictReceive operation.

## Throws

A mapped Stellar error when the transaction cannot be built.

## Example

```ts
import { buildPathPayment } from 'astral-loom-kit';

const tx = buildPathPayment({
  source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  sourceSequence: '100',
  sendAssetCode: 'XLM',
  sendMax: '10',
  destination: 'GDJTCF62UUYSAFAVIXHPRBR4AUZV6NYJR75INVDXLLRZLZQ62S44443R',
  destAssetCode: 'XLM',
  destAmount: '10',
  network: 'testnet',
});
console.log(tx.operations[0].type);
```
