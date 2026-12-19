[**astral-loom-kit**](../README.md)

***

[astral-loom-kit](../README.md) / Sep38DeliveryMethod

# Interface: Sep38DeliveryMethod

Defined in: sep/sep38.ts:105

A delivery method supported by an anchor for an off-chain asset.

## Example

```ts
import type { Sep38DeliveryMethod } from 'astral-loom-kit';

const method: Sep38DeliveryMethod = {
  name: 'PIX',
  description: 'Send BRL to a PIX key.',
};
```

## Properties

### description

> **description**: `string`

Defined in: sep/sep38.ts:109

Human-readable description of the delivery method.

***

### name

> **name**: `string`

Defined in: sep/sep38.ts:107

Machine-readable delivery method name used in quote requests.
