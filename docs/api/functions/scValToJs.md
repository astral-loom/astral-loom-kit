[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / scValToJs

# Function: scValToJs()

> **scValToJs**(`val`): `unknown`

Defined in: [soroban/helpers.ts:128](https://github.com/Blessed-Femi/astral-loom-kit/blob/f6966bec5f4425f0d2abd47d9ec3884ac73b54d7/src/soroban/helpers.ts#L128)

Decode an ScVal into a friendly JavaScript value.

This is a small wrapper over the Stellar SDK decoder used by
`diffSimulationFootprint` to display state change values.

## Parameters

### val

`ScVal`

ScVal to decode.

## Returns

`unknown`

The decoded JavaScript value, typically a primitive, array, object or bigint.

## Example

```ts
import { jsToScVal, scValToJs } from 'astral-loom-kit';

const value = scValToJs(jsToScVal('hello'));
console.log(value); // 'hello'
```
