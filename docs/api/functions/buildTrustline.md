[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / buildTrustline

# Function: buildTrustline()

> **buildTrustline**(`params`): `Transaction`

Defined in: [transactions/helpers.ts:150](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/transactions/helpers.ts#L150)

Builds an unsigned Stellar change-trust transaction.

## Parameters

### params

[`BuildTrustlineParams`](../interfaces/BuildTrustlineParams.md)

Trustline parameters.

## Returns

`Transaction`

An unsigned Stellar transaction with one changeTrust operation.

## Throws

A mapped Stellar error when the transaction cannot be built.

## Example

```ts
import { buildTrustline } from 'astral-loom-kit';

const tx = buildTrustline({
  source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  sourceSequence: '100',
  assetCode: 'USDC',
  assetIssuer: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  network: 'testnet',
});
console.log(tx.operations[0].type);
```
