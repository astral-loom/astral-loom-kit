[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / InvokeContractParams

# Interface: InvokeContractParams

Defined in: [soroban/helpers.ts:30](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/soroban/helpers.ts#L30)

Parameters for building a Soroban contract invocation transaction.

## Example

```ts
import { jsToScVal, type InvokeContractParams } from 'astral-loom-kit';

const params: InvokeContractParams = {
  contractId: 'CAZUSJDKMQDCPW2Z4ZTBEH5DP3Q5LVJXODP6OGXUVB2XDAEK4BPVAZGS',
  method: 'increment',
  args: [jsToScVal(1)],
  source: 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN',
  sourceSequence: '100',
  network: 'testnet',
};
```

## Properties

### args?

> `optional` **args?**: `ScVal`[]

Defined in: [soroban/helpers.ts:36](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/soroban/helpers.ts#L36)

Optional ScVal arguments passed to the method.

***

### contractId

> **contractId**: `string`

Defined in: [soroban/helpers.ts:32](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/soroban/helpers.ts#L32)

Contract address (C...) to invoke.

***

### fee?

> `optional` **fee?**: `string`

Defined in: [soroban/helpers.ts:44](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/soroban/helpers.ts#L44)

Optional transaction fee in stroops. Defaults to the network base fee.

***

### method

> **method**: `string`

Defined in: [soroban/helpers.ts:34](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/soroban/helpers.ts#L34)

Contract method name to call.

***

### network

> **network**: [`NetworkName`](../type-aliases/NetworkName.md)

Defined in: [soroban/helpers.ts:42](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/soroban/helpers.ts#L42)

Target Stellar network name.

***

### source

> **source**: `string`

Defined in: [soroban/helpers.ts:38](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/soroban/helpers.ts#L38)

Source account public key (G...).

***

### sourceSequence

> **sourceSequence**: `string`

Defined in: [soroban/helpers.ts:40](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/soroban/helpers.ts#L40)

Current sequence number of the source account as a string.
