[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / buildInvokeContractTx

# Function: buildInvokeContractTx()

> **buildInvokeContractTx**(`params`): `Transaction`

Defined in: [soroban/helpers.ts:71](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/soroban/helpers.ts#L71)

Builds a Soroban contract invocation transaction.
Note: This creates the transaction, but you typically need to simulate it
using SorobanRpc before signing and submitting.

## Parameters

### params

[`InvokeContractParams`](../interfaces/InvokeContractParams.md)

Contract invocation parameters.

## Returns

`Transaction`

An unsigned Stellar transaction containing the invoke operation.

## Throws

A mapped Stellar error when the transaction cannot be built.

## Example

```ts
import { buildInvokeContractTx, jsToScVal } from 'astral-loom-kit';

const tx = buildInvokeContractTx({
  contractId: 'CAZUSJDKMQDCPW2Z4ZTBEH5DP3Q5LVJXODP6OGXUVB2XDAEK4BPVAZGS',
  method: 'increment',
  args: [jsToScVal(1)],
  source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  sourceSequence: '100',
  network: 'testnet',
});
console.log(tx.operations.length);
```
